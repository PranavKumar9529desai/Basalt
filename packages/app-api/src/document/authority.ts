import { isDocumentConflictError } from "./types";
import type {
  AcquireOptions,
  DocumentLease,
  DocumentRev,
  LeafAdapter,
} from "./types";
import {
  matchesSavedDocumentFingerprint,
  matchesSavedTextFingerprint,
  savedTextFingerprintLength,
  type SavedTextDocument,
} from "./fingerprint";
import { DocumentPath } from "./documentPath";
import type { FileChangeBatch } from "../domain";

/**
 * Hub-owned canonical document authority (ADR-0140 decision 44, spec #510).
 *
 * One instance per app runtime, injected as
 * `ViewServices.documentAuthority`. It owns the path registry, the single
 * external-change subscription, the one quit/vault-switch flush barrier and
 * rename/discard bookkeeping; the per-path state machine lives in
 * {@link DocumentPath}.
 */
export class DocumentAuthority {
  private entries = new Map<string, DocumentPath>();
  private externalSubscriptions = new Set<symbol>();
  private externalSubscribe:
    | ((handler: (batch: FileChangeBatch) => void) => () => void)
    | null = null;
  private externalUnsubscribe: (() => void) | null = null;
  private disposed = false;

  /** Number of open paths (test/inspection surface). */
  get size(): number {
    return this.entries.size;
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  /** Paths currently open (test/inspection surface). */
  paths(): string[] {
    return [...this.entries.keys()];
  }

  /** True when the given path has unsaved edits or an unresolved conflict. */
  isDirty(path: string): boolean {
    const entry = this.entries.get(path);
    return entry ? Boolean(entry.conflict || entry.isDirty()) : false;
  }

  /** All open paths with unsaved edits or unresolved conflicts. */
  dirtyPaths(): string[] {
    const dirty: string[] = [];
    for (const [path, entry] of this.entries) {
      if (entry.conflict || entry.isDirty()) dirty.push(path);
    }
    return dirty;
  }

  /** Canonical saved-text fingerprint of an open path's baseline. */
  getSavedFingerprint(path: string): string | undefined {
    return this.entries.get(path)?.fingerprint;
  }

  /** Length encoded in an open path's saved-text fingerprint. */
  getSavedLength(path: string): number | undefined {
    const fingerprint = this.entries.get(path)?.fingerprint;
    return fingerprint === undefined
      ? undefined
      : savedTextFingerprintLength(fingerprint);
  }

  /** True when `text` matches an open path's canonical saved baseline. */
  matchesSavedText(path: string, text: string): boolean {
    return matchesSavedTextFingerprint(
      this.entries.get(path)?.fingerprint,
      text,
    );
  }

  /** Doc-side saved match against an open path's canonical baseline. */
  matchesSavedDoc(path: string, doc: SavedTextDocument): boolean {
    return matchesSavedDocumentFingerprint(
      this.entries.get(path)?.fingerprint,
      doc,
    );
  }

  /** Flush dirty leases for a single path, if open. */
  async flushPath(path: string): Promise<void> {
    const entry = this.entries.get(path);
    if (!entry) return;
    await entry.flushDirty();
  }

  /**
   * Register a lease. `doc`/`rev` are the already-read disk state: the
   * authority creates leases only from a successful disk read, so a failed
   * load does not look like a clean empty document.
   *
   * The first acquire for a path seeds the shared baseline. Later acquires
   * for the same path inherit it: a leaf that misread the disk cannot reset
   * a dirty path's CAS expectation.
   */
  acquire<T>(
    path: string,
    leafId: string,
    adapter: LeafAdapter<T>,
    seed: { doc: T; rev: DocumentRev; fingerprint?: string },
    options: AcquireOptions = {},
  ): DocumentLease {
    if (this.disposed) throw new Error("DocumentAuthority is disposed");
    let entry = this.entries.get(path);
    if (!entry) {
      entry = new DocumentPath(
        path,
        adapter as LeafAdapter<unknown>,
        seed as { doc: unknown; rev: DocumentRev; fingerprint?: string },
        options.debounceMs ?? 500,
      );
      entry.onEmpty = (empty) => {
        empty.dispose();
        if (this.entries.get(empty.path) === empty) {
          this.entries.delete(empty.path);
        }
      };
      this.entries.set(path, entry);
    }
    const record = entry.addLease(leafId, adapter as LeafAdapter<unknown>);
    return entry.makeLease(record);
  }

  /**
   * Read-then-acquire: the load happens first, so a failed read throws and
   * leaves no lease and no entry behind.
   */
  async open<T>(
    path: string,
    leafId: string,
    adapter: LeafAdapter<T>,
    options: AcquireOptions = {},
  ): Promise<DocumentLease> {
    const loaded = await adapter.load();
    return this.acquire(path, leafId, adapter, loaded, options);
  }

  /**
   * Single quit/vault-switch barrier: drains every open document. Resolves
   * with the paths still dirty after the attempt.
   */
  async flushAll(): Promise<string[]> {
    const entries = [...this.entries.values()];
    await Promise.all(entries.map((entry) => entry.flushDirty()));
    const dirtyPaths = new Set<string>();
    for (const entry of entries) {
      if (entry.conflict || entry.isDirty()) dirtyPaths.add(entry.path);
    }
    return [...dirtyPaths];
  }

  /** One subscription for external changes, ref-counted across callers. */
  attachExternalSource(
    subscribe: (handler: (batch: FileChangeBatch) => void) => () => void,
  ): { dispose(): void } {
    const id = Symbol("external");
    if (
      this.externalSubscribe &&
      this.externalSubscribe !== subscribe &&
      this.externalSubscriptions.size > 0
    ) {
      // A new source replaces the old one (vault switch rebuilt services).
      this.externalUnsubscribe?.();
      this.externalUnsubscribe = null;
      this.externalSubscribe = null;
    }
    this.externalSubscriptions.add(id);
    if (!this.externalUnsubscribe) {
      this.externalSubscribe = subscribe;
      this.externalUnsubscribe = subscribe((batch) =>
        this.notifyExternal(batch),
      );
    }
    let disposed = false;
    return {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.externalSubscriptions.delete(id);
        if (this.externalSubscriptions.size === 0) {
          this.externalUnsubscribe?.();
          this.externalUnsubscribe = null;
          this.externalSubscribe = null;
        }
      },
    };
  }

  /** Fan an external-change batch out to the open paths it names. */
  notifyExternal(batch: FileChangeBatch): void {
    if (this.disposed) return;
    const handled = new Set<string>();
    for (const change of batch.changes) {
      handled.add(change.path);
      const kind = change.kind === "deleted" ? "deleted" : "modified";
      this.entries.get(change.path)?.handleExternal(kind);
    }
    for (const path of batch.paths) {
      if (!handled.has(path)) this.entries.get(path)?.handleExternal("modified");
    }
    if (batch.truncated) {
      for (const [path, entry] of this.entries) {
        if (!handled.has(path)) entry.handleExternal("modified");
      }
    }
  }

  /**
   * Rename/move: transfer baseline, dirty and conflict state to the new
   * canonical path so the next save lands there instead of recreating the
   * old one.
   */
  rekey(from: string, to: string): void {
    if (from === to) return;
    const source = this.entries.get(from);
    if (!source) return;
    const target = this.entries.get(to);
    this.entries.delete(from);
    if (target) {
      source.mergeInto(target);
      target.notifyState();
      return;
    }
    source.rename(to);
    this.entries.set(to, source);
  }

  /** Fixture deletion: drop edits without writing. Leases stay registered. */
  discardPath(path: string): number {
    const entry = this.entries.get(path);
    if (!entry) return 0;
    const count = entry.discard();
    this.entries.delete(path);
    return count;
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.entries.values()) entry.dispose();
    this.entries.clear();
    this.externalUnsubscribe?.();
    this.externalUnsubscribe = null;
    this.externalSubscribe = null;
    this.externalSubscriptions.clear();
  }
}

export { isDocumentConflictError };
