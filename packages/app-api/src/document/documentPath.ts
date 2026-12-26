import { RunOnceScheduler, SingleFlight } from "@workspace/utils/pure";
import {
  matchesSavedDocumentFingerprint,
  matchesSavedTextFingerprint,
  savedTextFingerprintLength,
} from "./fingerprint";
import {
  DocumentConflictError,
  isDocumentConflictError,
  type DocumentConflictState,
  type DocumentLease,
  type DocumentLeaseState,
  type DocumentRev,
  type LeafAdapter,
  type LeafSaveResult,
} from "./types";

/** One leaf registered on a path. */
export interface LeaseRecord {
  leafId: string;
  adapter: LeafAdapter<unknown>;
  path: DocumentPath;
  dirty: boolean;
  discarded: boolean;
}

function normalizePersistResult<T>(
  result: DocumentRev | LeafSaveResult<T>,
  sent: T,
  adapter: LeafAdapter<T>,
): { rev: DocumentRev; written: T; fingerprint: string } {
  if (result !== null && typeof result === "object" && "rev" in result) {
    const written = result.written ?? sent;
    return {
      rev: result.rev,
      written,
      fingerprint: adapter.fingerprint(written),
    };
  }
  return {
    rev: result as DocumentRev,
    written: sent,
    fingerprint: adapter.fingerprint(sent),
  };
}

function conflictState(
  path: DocumentPath,
  lease: LeaseRecord,
): DocumentLeaseState {
  if (path.conflict === "deleted") return "deleted";
  if (path.conflict === "modified") return "conflict";
  if (lease.dirty) return "dirty";
  return "clean";
}

/**
 * Per-canonical-path document state machine: exactly one baseline revision,
 * fingerprint, conflict, in-flight save and autosave timer for every leaf
 * showing the path. Owned by {@link DocumentAuthority}, one instance per path.
 */
export class DocumentPath {
  readonly path: string;
  rev: DocumentRev;
  fingerprint: string;
  conflict: DocumentConflictState = null;
  readonly leases = new Map<string, LeaseRecord>();
  private readonly seedAdapter: LeafAdapter<unknown>;
  private readonly debounceMs: number;
  private saveTimer: RunOnceScheduler | null = null;
  private readonly flights = new SingleFlight<void>();
  /** One coalesced disk probe: concurrent external events share one read. */
  private probeFlight: Promise<void> | null = null;
  /** Bumped by every mutation, to detect edits landing mid-flight. */
  private revision = 0;
  private pendingExternal: "modified" | "deleted" | null = null;
  private discarded = false;
  /** True after merge/dispose: in-flight work settles nothing into this path. */
  private detached = false;
  /** Called once the last lease releases, so the registry can prune. */
  onEmpty: ((path: DocumentPath) => void) | null = null;

  constructor(
    path: string,
    adapter: LeafAdapter<unknown>,
    seed: { doc: unknown; rev: DocumentRev; fingerprint?: string },
    debounceMs: number,
  ) {
    this.path = path;
    this.rev = seed.rev;
    this.fingerprint = seed.fingerprint ?? adapter.fingerprint(seed.doc);
    this.seedAdapter = adapter;
    this.debounceMs = debounceMs;
  }

  /** Probe with a live lease's adapter, not the first one ever acquired. */
  private get probe(): LeafAdapter<unknown> {
    for (const record of this.leases.values()) return record.adapter;
    return this.seedAdapter;
  }

  get isDiscarded(): boolean {
    return this.discarded;
  }

  hasLeases(): boolean {
    return this.leases.size > 0;
  }

  stateOf(record: LeaseRecord): DocumentLeaseState {
    return conflictState(this, record);
  }

  isDirty(): boolean {
    if (this.conflict) return true;
    for (const record of this.leases.values()) {
      if (record.dirty) return true;
    }
    return false;
  }

  addLease(leafId: string, adapter: LeafAdapter<unknown>): LeaseRecord {
    const record: LeaseRecord = {
      leafId,
      adapter,
      path: this,
      dirty: false,
      discarded: false,
    };
    this.leases.set(leafId, record);
    this.notifyState();
    return record;
  }

  makeLease(record: LeaseRecord): DocumentLease {
    return {
      get path() {
        return record.path.path;
      },
      leafId: record.leafId,
      state: () => conflictState(record.path, record),
      revision: () => record.path.rev,
      getSavedFingerprint: () => record.path.fingerprint,
      getSavedLength: () =>
        savedTextFingerprintLength(record.path.fingerprint),
      matchesSavedText: (text: string) =>
        matchesSavedTextFingerprint(record.path.fingerprint, text),
      matchesSavedDoc: (doc) =>
        matchesSavedDocumentFingerprint(record.path.fingerprint, doc),
      mutated: () => record.path.mutate(record),
      flush: () => record.path.flush(record, false),
      resolveKeepMine: () => record.path.flush(record, true),
      resolveReload: () => record.path.reload(record),
      rebase: (doc: unknown, rev: DocumentRev, fingerprint?: string) =>
        record.path.rebase(record, doc, rev, fingerprint),
      release: () => record.path.release(record),
    };
  }

  private mutate(record: LeaseRecord): void {
    if (this.discarded) return;
    record.dirty = true;
    this.revision += 1;
    this.notifyState();
    if (this.conflict) return;
    this.armSaveTimer();
  }

  private armSaveTimer(): void {
    this.saveTimer ??= new RunOnceScheduler(() => {
      this.saveTimer = null;
      void this.flushDirty();
    }, this.debounceMs);
    this.saveTimer.schedule();
  }

  private async flush(record: LeaseRecord, force: boolean): Promise<void> {
    if (this.discarded) return;
    this.saveTimer?.cancel();
    await this.save(record, force);
  }

  /** Save every dirty lease of this path, one write at a time. */
  async flushDirty(): Promise<void> {
    for (const record of this.leases.values()) {
      if (record.discarded || (!record.dirty && !this.conflict)) continue;
      try {
        await this.save(record, false);
      } catch (error) {
        if (!isDocumentConflictError(error)) {
          console.error(
            "[DocumentAuthority] Failed to flush document:",
            this.path,
            error,
          );
        }
      }
    }
  }

  /**
   * One save per path: the first caller runs, others join the same flight
   * and then re-check, so mutations landing mid-write re-dirty instead of
   * being dropped.
   */
  private isDetached(): boolean {
    return this.discarded || this.detached;
  }

  private async save(record: LeaseRecord, force: boolean): Promise<void> {
    for (;;) {
      if (this.isDetached()) return;
      if (this.conflict && !force) throw new DocumentConflictError();
      const payload = record.adapter.serialize();
      const sentFingerprint = record.adapter.fingerprint(payload);
      const revisionAtEntry = this.revision;
      const expected = this.rev;
      await this.flights.do(this.path, async () => {
        let saved: { rev: DocumentRev; written: unknown; fingerprint: string };
        try {
          const result = await record.adapter.persist(payload, { expected, force });
          saved = normalizePersistResult(result, payload, record.adapter);
        } catch (error) {
          if (this.isDetached()) return;
          if (isDocumentConflictError(error)) {
            this.enterConflict("modified");
            throw error instanceof DocumentConflictError
              ? error
              : new DocumentConflictError(
                  error instanceof Error ? error.message : undefined,
                );
          }
          throw error;
        }
        // A discard or rename/merge may have handed this lease to another
        // path while the write was in flight: settle nothing into this one.
        if (this.isDetached()) return;
        const previousFingerprint = this.fingerprint;
        this.rev = saved.rev;
        // The baseline is what disk holds: save-time linting can rewrite the
        // sent bytes, so the fingerprint comes from the written document.
        this.fingerprint = saved.fingerprint;
        if (force) this.clearConflict();
        // Every lease shares this baseline but keeps its own in-memory doc:
        // a sibling at the baseline adopts the written bytes, a sibling holding
        // the same edit adopts them as a no-op, and a diverging sibling
        // surfaces as a conflict, so no next CAS write passes against the new
        // revision and silently drops this save.
        const siblings = [...this.leases.values()].filter(
          (candidate) =>
            candidate !== record &&
            !candidate.discarded &&
            // Two leases over one adapter see the same in-memory document.
            candidate.adapter !== record.adapter,
        );
        // Pre-scan before applying to anyone so the conflict broadcast
        // precedes every reload (ADR-0140 decision 44), including an earlier
        // clean sibling.
        const siblingConflict = siblings.some(
          (candidate) =>
            !this.canAdopt(
              candidate,
              previousFingerprint,
              sentFingerprint,
              force,
            ),
        );
        if (siblingConflict) this.enterConflict("modified");
        // One pane notification per lease carrying the written bytes and the
        // new revision; the saving lease is settled even when a sibling
        // conflicts because its write did land.
        const ownApplied = await this.applySettlement(
          record,
          saved.written,
          saved.rev,
          payload,
          true,
          sentFingerprint,
          saved.fingerprint,
        );
        if (this.isDetached()) return;
        if (!ownApplied) {
          record.dirty = true;
          this.enterConflict("modified");
        }
        if (!siblingConflict && ownApplied) {
          for (const sibling of siblings) {
            if (this.isDetached()) return;
            const applied = await this.applySettlement(
              sibling,
              saved.written,
              saved.rev,
              payload,
              false,
              sentFingerprint,
              saved.fingerprint,
            );
            if (this.isDetached()) return;
            if (!applied) {
              // The leaf refused the bytes: leaving it saved-clean would hide the loss.
              sibling.dirty = true;
              this.enterConflict("modified");
              break;
            }
          }
        }
        if (this.isDetached()) return;
        this.refreshDirty();
        this.notifyState();
        await this.settlePendingExternal();
      });
      if (this.isDetached()) return;
      if (this.conflict || this.revision === revisionAtEntry) return;
      // Edits landed during the flight: loop and write them too.
    }
  }

  /** Deliver one write settlement to a lease's pane callback. */
  private async applySettlement(
    record: LeaseRecord,
    written: unknown,
    savedRev: DocumentRev,
    sent: unknown,
    own: boolean,
    sentFingerprint: string,
    savedFingerprint: string,
  ): Promise<boolean> {
    const adapter = record.adapter;
    if (adapter.onSaved) {
      // Project the pane's dirty/save status from this callback. Keep a lease
      // dirty through the callback when edits landed mid-flight (its current
      // bytes match neither the sent nor the written document), so the pane
      // projects "unsaved" instead of a false "saved"; a normal settlement
      // marks clean first so the callback can project "saved".
      record.dirty =
        own &&
        record.dirty &&
        !this.matchesSettlement(adapter, sentFingerprint, savedFingerprint);
      try {
        const verdict = await adapter.onSaved(written, savedRev, { sent, own });
        if (verdict === false) {
          record.dirty = true;
          return false;
        }
      } catch (error) {
        record.dirty = true;
        throw error;
      }
      if (own) {
        try {
          record.dirty =
            adapter.fingerprint(adapter.serialize()) !== savedFingerprint;
        } catch {
          record.dirty = true;
        }
      }
      return true;
    }
    if (own) {
      // Other adapters already hold the serialized document; only mirror when
      // a backend rewrote the sent bytes.
      if (written === sent) return true;
      const verdict = await adapter.apply(written, savedRev);
      return verdict !== false;
    }
    const verdict = await adapter.apply(written, savedRev);
    return verdict !== false;
  }

  /** True when a lease's current bytes are the sent or written document. */
  private matchesSettlement(
    adapter: LeafAdapter<unknown>,
    sentFingerprint: string,
    savedFingerprint: string,
  ): boolean {
    try {
      const current = adapter.fingerprint(adapter.serialize());
      return current === sentFingerprint || current === savedFingerprint;
    } catch {
      return false;
    }
  }

  /**
   * Losslessness test for adopting the saved bytes into a sibling. A clean
   * sibling at the pre-save baseline (or already holding the saved bytes)
   * qualifies. A non-forced save also qualifies a sibling carrying exactly the
   * bytes it committed: a split pane received the same broadcast edit, so its
   * dirty flag alone is not evidence of divergent edits. A forced keep-mine
   * resolution qualifies only baseline siblings, leaving the conflict the user
   * is resolving visible to the others.
   */
  private canAdopt(
    record: LeaseRecord,
    previousFingerprint: string,
    sentFingerprint: string,
    force: boolean,
  ): boolean {
    try {
      const fingerprint = record.adapter.fingerprint(record.adapter.serialize());
      if (fingerprint === previousFingerprint) return !record.dirty;
      if (force) return false;
      return (
        fingerprint === sentFingerprint || fingerprint === this.fingerprint
      );
    } catch {
      return false;
    }
  }

  /** Recompute each lease's dirty flag against the advanced baseline. */
  private refreshDirty(): void {
    for (const record of this.leases.values()) {
      try {
        record.dirty =
          record.adapter.fingerprint(record.adapter.serialize()) !==
          this.fingerprint;
      } catch {
        record.dirty = true;
      }
    }
  }

  /** Fan an external change for this path into its leases. */
  handleExternal(kind: "modified" | "deleted"): void {
    if (this.discarded) return;
    if (kind === "deleted") {
      this.enterConflict("deleted");
      return;
    }
    if (this.flights.isExecuting(this.path)) {
      // Own-save echo or a real external write during our save: the settle
      // recheck decides once the write returns, from the advanced baseline.
      this.pendingExternal = "modified";
      return;
    }
    if (this.conflict || this.isDirty()) {
      this.enterConflict("modified");
      return;
    }
    void this.probeDisk();
  }

  /**
   * Single probe read for a clean path. One read serves every lease: an
   * identical revision/fingerprint is an own-save echo or a no-op touch;
   * anything else advances the shared baseline and applies the document to
   * each lease exactly once.
   */
  private async probeDisk(): Promise<void> {
    if (this.probeFlight) return this.probeFlight;
    const flight = this.runProbe().finally(() => {
      if (this.probeFlight === flight) this.probeFlight = null;
    });
    this.probeFlight = flight;
    return flight;
  }

  private async runProbe(): Promise<void> {
    // A save, reload or rebase can advance the baseline while the read is in
    // flight; the loaded bytes then predate it. Re-read against the new
    // baseline instead of applying stale bytes and rolling `rev` back.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const entryRev = this.rev;
      const entryFingerprint = this.fingerprint;
      const adapter = this.probe;
      let loaded: { doc: unknown; rev: DocumentRev; fingerprint?: string };
      try {
        loaded = await adapter.load();
      } catch {
        return; // Probe failed: no baseline movement, no reload.
      }
      if (this.discarded) return;
      if (this.rev !== entryRev || this.fingerprint !== entryFingerprint) {
        continue;
      }
      if (this.conflict || this.isDirty()) {
        this.enterConflict("modified");
        return;
      }
      const fingerprint =
        loaded.fingerprint ?? adapter.fingerprint(loaded.doc);
      if (fingerprint === this.fingerprint) {
        // Own-save echo or a no-op touch: only the revision moved.
        this.rev = loaded.rev;
        return;
      }
      const refused: LeaseRecord[] = [];
      for (const record of this.leases.values()) {
        const applied = await record.adapter.apply(loaded.doc, loaded.rev);
        if (applied === false) refused.push(record);
      }
      if (refused.length > 0) {
        // Keep the old baseline: a leaf that refused the bytes is not clean.
        for (const record of refused) record.dirty = true;
        this.enterConflict("modified");
        return;
      }
      this.rev = loaded.rev;
      this.fingerprint = fingerprint;
      this.notifyState();
      return;
    }
  }

  private enterConflict(kind: Exclude<DocumentConflictState, null>): void {
    const was = this.conflict;
    this.conflict = kind;
    this.saveTimer?.cancel();
    this.saveTimer = null;
    if (was === kind) return;
    // Broadcast to every lease BEFORE anything can reload.
    for (const record of this.leases.values()) {
      record.adapter.onConflict?.(kind);
    }
    this.notifyState();
  }

  private clearConflict(): void {
    if (!this.conflict) return;
    this.conflict = null;
    for (const record of this.leases.values()) {
      record.adapter.onConflict?.(null);
    }
  }

  /** A pending external event is re-decided once our write settles. */
  private async settlePendingExternal(): Promise<void> {
    const pending = this.pendingExternal;
    if (!pending) return;
    this.pendingExternal = null;
    if (pending === "deleted") {
      this.enterConflict("deleted");
      return;
    }
    if (this.isDirty()) {
      this.enterConflict("modified");
      return;
    }
    await this.probeDisk();
  }

  /** Fail-closed reload: apply only what a successful read returned. */
  private async reload(record: LeaseRecord): Promise<void> {
    if (this.discarded || !this.conflict) return;
    const revisionAtLoad = this.revision;
    const revAtLoad = this.rev;
    const fingerprintAtLoad = this.fingerprint;
    const stillCurrent = (): boolean =>
      !this.discarded &&
      this.detached === false &&
      this.conflict !== null &&
      this.revision === revisionAtLoad &&
      this.rev === revAtLoad &&
      this.fingerprint === fingerprintAtLoad;
    let loaded: { doc: unknown; rev: DocumentRev; fingerprint?: string };
    try {
      loaded = await record.adapter.load();
    } catch {
      // No apply happened: conflict, dirty state and baseline stay.
      return;
    }
    // An edit/save landed while the read was in flight: applying the older
    // disk bytes would overwrite newer edits. Keep the conflict and baseline.
    if (!stillCurrent()) return;
    const applied = await record.adapter.apply(loaded.doc, loaded.rev);
    if (!stillCurrent()) return;
    if (applied === false) {
      // The leaf did not take the disk bytes: keep conflict and baseline.
      return;
    }
    // Apply to siblings before committing: one refusal keeps that lease
    // dirty and the conflict open instead of reporting a clean reload.
    const refused: LeaseRecord[] = [];
    for (const lease of this.leases.values()) {
      if (lease === record) continue;
      const verdict = await lease.adapter.apply(loaded.doc, loaded.rev);
      if (!stillCurrent()) return;
      if (verdict === false) refused.push(lease);
    }
    if (refused.length > 0) {
      for (const lease of refused) lease.dirty = true;
      this.enterConflict("modified");
      return;
    }
    if (!stillCurrent()) return;
    this.rev = loaded.rev;
    this.fingerprint =
      loaded.fingerprint ?? record.adapter.fingerprint(loaded.doc);
    this.pendingExternal = null;
    this.clearConflict();
    for (const lease of this.leases.values()) {
      lease.discarded = false;
      lease.dirty = false;
    }
    this.saveTimer?.cancel();
    this.saveTimer = null;
    this.notifyState();
  }

  /** Refresh the shared baseline from a verified leaf read (markLoaded). */
  rebase(
    record: LeaseRecord,
    doc: unknown,
    rev: DocumentRev,
    fingerprint?: string,
  ): void {
    this.rev = rev;
    this.fingerprint = fingerprint ?? record.adapter.fingerprint(doc);
    this.clearConflict();
    this.refreshDirty();
    if (!this.isDirty()) {
      this.saveTimer?.cancel();
      this.saveTimer = null;
    }
    this.notifyState();
  }

  private async release(record: LeaseRecord): Promise<void> {
    const wasDirty = record.dirty && !record.discarded;
    try {
      if (wasDirty && !this.conflict && !this.discarded) {
        await this.save(record, false).catch((error) => {
          if (!isDocumentConflictError(error)) console.error(error);
        });
      }
    } finally {
      // Only unregister the record we released: the same leafId may have
      // been reacquired while this release was flushing.
      if (this.leases.get(record.leafId) === record) {
        this.leases.delete(record.leafId);
      }
      if (this.leases.size === 0) this.onEmpty?.(this);
    }
  }

  /** Rename/move in place (no other entry holds the target path). */
  rename(to: string): void {
    (this as { path: string }).path = to;
  }

  /**
   * Merge into an entry that already exists for the target path. Target
   * baseline wins (it describes the same file); source conflict and dirty
   * leases transfer so no edit is lost.
   */
  mergeInto(target: DocumentPath): void {
    let transferredDirty = false;
    for (const record of this.leases.values()) {
      record.path = target;
      target.leases.set(record.leafId, record);
      if (record.dirty) {
        target.revision += 1;
        transferredDirty = true;
      }
    }
    this.leases.clear();
    if (this.conflict) {
      // Route through enterConflict so the target's leaves get onConflict.
      target.enterConflict(this.conflict);
    } else if (transferredDirty && !target.conflict) {
      target.armSaveTimer();
    }
    this.dispose();
  }

  /** Fixture deletion: drop edits without writing. Leases stay registered. */
  discard(): number {
    this.discarded = true;
    this.pendingExternal = null;
    this.saveTimer?.cancel();
    this.saveTimer = null;
    this.clearConflict();
    let count = 0;
    for (const record of this.leases.values()) {
      record.discarded = true;
      record.dirty = false;
      record.adapter.onStateChange?.("clean");
      count += 1;
    }
    return count;
  }

  notifyState(): void {
    for (const record of this.leases.values()) {
      record.adapter.onStateChange?.(conflictState(this, record));
    }
  }

  dispose(): void {
    this.detached = true;
    this.saveTimer?.cancel();
    this.saveTimer = null;
    this.flights.clear();
  }
}
