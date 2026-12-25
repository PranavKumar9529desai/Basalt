import { EditorSelection, Transaction, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  DocumentAuthority,
  isDocumentConflictError,
  type DocumentLease,
  type DocumentLeaseState,
  type DocumentRev,
  type LeafAdapter,
  type LeafPersistCas,
} from "@workspace/views";
import type { FileChangeBatch } from "@workspace/views";
import { AUTOSAVE_DEBOUNCE_MS } from "../saveManager";
import {
  readNotePayload,
  saveNotePayload,
  savedTextFingerprint,
  type CasDocTarget,
  type CasSaveContext,
  type NoteCasTracker,
} from "./saveCas";
import { authorityDocumentApply } from "./viewEvents";
import type { NoteIO } from "./types";

/**
 * Editor-side primitives the lease set drives. The controller supplies them
 * as closures so the CM6 details stay in the controller and the lease and
 * adapter bookkeeping lives here (ADR-0140 decision 44, #510).
 */
export interface MarkdownDocumentSurface {
  io: NoteIO;
  /** Host-owned authority when the services provide one; undefined in tests. */
  sharedAuthority(): DocumentAuthority | undefined;
  /** Path the store currently names (status/banner target). */
  currentPath(): string | null;
  /** Path the live view is rendering. */
  appliedPath(): string | null;
  liveView(): EditorView | null;
  cachedState(path: string): EditorState | undefined;
  cachedText(path: string): string | undefined;
  cacheState(path: string, state: EditorState): void;
  setSavedText(path: string, text: string): void;
  markDirty(path: string): void;
  clearDirty(path: string): void;
  noteSaved(path: string): void;
  cancelScheduledSave(path: string): void;
  projectDirty(path: string): void;
  isDirty(path: string): boolean;
  onConflictChange?(conflict: boolean): void;
}

/**
 * CM6 side of one document lease: the authority owns the baseline, conflict
 * and write ordering; this adapter maps its contract onto the editor's live
 * view and cached states.
 */
export class MarkdownLeafAdapter implements LeafAdapter<string> {
  path: string;
  private readonly io: NoteIO;
  private readonly host: MarkdownDocumentLeases;
  /** Exact bytes the last persist committed: save-time linting can rewrite
   *  the sent text, and the editor mirrors these back after the flush. */
  private written: {
    text: string;
    rev: DocumentRev;
    sent: string;
  } | null = null;

  constructor(io: NoteIO, path: string, host: MarkdownDocumentLeases) {
    this.io = io;
    this.path = path;
    this.host = host;
  }

  serialize(): string {
    return this.host.documentText(this.path) ?? "";
  }

  async load(): Promise<{ doc: string; rev: DocumentRev }> {
    const payload = await readNotePayload(this.io, this.path);
    return { doc: payload.content, rev: payload.rev ?? null };
  }

  fingerprint(doc: string): string {
    return savedTextFingerprint(doc);
  }

  async persist(doc: string, cas: LeafPersistCas): Promise<DocumentRev> {
    const result = await saveNotePayload(this.io, this.path, doc, {
      expectedRev: cas.expected,
      force: cas.force,
    });
    const text =
      typeof result?.content === "string" ? result.content : doc;
    const rev = result?.rev ?? cas.expected;
    this.written = { text, rev, sent: doc };
    return rev;
  }

  apply(doc: string, rev: DocumentRev): boolean {
    return this.host.applyDocument(this.path, doc, rev);
  }

  onConflict(state: "modified" | "deleted" | null): void {
    this.host.handleConflict(this.path, state);
  }

  onStateChange(state: DocumentLeaseState): void {
    this.host.handleState(this.path, state);
  }

  /** Move this adapter with a rename; the old written snapshot is stale. */
  rename(to: string): void {
    this.path = to;
    this.written = null;
  }

  /** Take the bytes committed by the last persist, once. */
  takeWritten(): {
    text: string;
    rev: DocumentRev;
    sent: string;
  } | null {
    const written = this.written;
    this.written = null;
    return written;
  }
}

/**
 * This pane's leases on the canonical authority: one per open document, plus
 * the adapter that maps each lease to the pane's CM state. The authority owns
 * the shared baseline/conflict broadcast; this set only owns CM6 application.
 */
export class MarkdownDocumentLeases {
  private readonly surface: MarkdownDocumentSurface;
  private readonly ownerId: string;
  private ownedAuthority: DocumentAuthority | null = null;
  private readonly leases = new Map<string, DocumentLease>();
  private readonly adapters = new Map<string, MarkdownLeafAdapter>();
  private externalSource?: { dispose(): void };

  constructor(surface: MarkdownDocumentSurface, ownerId: string) {
    this.surface = surface;
    this.ownerId = ownerId;
  }

  /** Attach the shell's external-change source; the authority keeps one
   *  subscription however many panes and leaves attach. */
  attachExternalSource(
    subscribe: (handler: (batch: FileChangeBatch) => void) => () => void,
  ): void {
    this.externalSource = this.authority().attachExternalSource(subscribe);
  }

  private authority(): DocumentAuthority {
    const shared = this.surface.sharedAuthority();
    if (shared) return shared;
    this.ownedAuthority ??= new DocumentAuthority();
    return this.ownedAuthority;
  }

  /** Register this pane as a lease holder, seeded with the already-read disk
   *  state. A later pane on the same path inherits the shared baseline. */
  acquire(path: string, seed: { doc: string; rev: DocumentRev }): DocumentLease {
    const existing = this.leases.get(path);
    if (existing) return existing;
    const adapter = new MarkdownLeafAdapter(this.surface.io, path, this);
    const lease = this.authority().acquire(
      path,
      `${this.ownerId}:${path}`,
      adapter,
      seed,
      { debounceMs: AUTOSAVE_DEBOUNCE_MS },
    );
    this.leases.set(path, lease);
    this.adapters.set(path, adapter);
    return lease;
  }

  has(path: string): boolean {
    return this.leases.has(path);
  }

  lease(path: string): DocumentLease | undefined {
    return this.leases.get(path);
  }

  state(path: string): DocumentLeaseState | undefined {
    return this.leases.get(path)?.state();
  }

  /** True when this pane's lease for `path` is dirty, conflicted, or deleted. */
  isDirty(path: string): boolean {
    const state = this.leases.get(path)?.state();
    return state === "dirty" || state === "conflict" || state === "deleted";
  }

  /** All paths whose lease in this pane is dirty, conflicted, or deleted. */
  dirtyPaths(): string[] {
    const paths: string[] = [];
    for (const [path, lease] of this.leases) {
      const state = lease.state();
      if (state === "dirty" || state === "conflict" || state === "deleted") {
        paths.push(path);
      }
    }
    return paths;
  }

  /** Bytes the last save of `path` committed, once. */
  takeWritten(path: string): { text: string; rev: DocumentRev } | null {
    return this.adapters.get(path)?.takeWritten() ?? null;
  }

  /** Unmount/close: flush under CAS, then unregister. */
  release(path: string): Promise<void> {
    const lease = this.leases.get(path);
    if (!lease) return Promise.resolve();
    this.leases.delete(path);
    this.adapters.delete(path);
    return lease.release().catch((error) => {
      if (!isDocumentConflictError(error)) console.error(error);
    });
  }

  /** Fixture/discard deletion: drop edits without writing, then unregister. */
  discard(path: string): void {
    const lease = this.leases.get(path);
    if (!lease) return;
    this.authority().discardPath(path);
    this.leases.delete(path);
    this.adapters.delete(path);
    void lease.release().catch(() => {});
  }

  /** Rename/move: the authority transfers the entry and this pane follows. */
  rekey(from: string, to: string): void {
    const lease = this.leases.get(from);
    if (lease) {
      this.leases.delete(from);
      this.leases.set(to, lease);
    }
    const adapter = this.adapters.get(from);
    if (adapter) {
      this.adapters.delete(from);
      adapter.rename(to);
      this.adapters.set(to, adapter);
    }
    (
      this.surface.sharedAuthority() ?? this.ownedAuthority
    )?.rekey(from, to);
  }

  // --- Adapter host -------------------------------------------------------

  documentText(path: string): string | null {
    if (this.surface.appliedPath() === path) {
      const live = this.surface.liveView();
      if (live) return live.state.doc.toString();
    }
    return this.surface.cachedState(path)?.doc.toString() ??
      this.surface.cachedText(path) ??
      null;
  }

  /** Apply authority bytes as a remote transaction. The selection is clamped
   *  into the new document (no history, same shape as the sibling-broadcast
   *  path), so a reload stays out of undo history. */
  applyDocument(path: string, text: string, _rev: DocumentRev): boolean {
    const view = this.surface.appliedPath() === path
      ? this.surface.liveView()
      : null;
    const state = view?.state ?? this.surface.cachedState(path);
    if (!state) return false;
    if (state.doc.toString() === text) {
      this.surface.setSavedText(path, text);
      if (view) this.surface.cacheState(path, view.state);
      return true;
    }
    const max = text.length;
    const ranges = state.selection.ranges.map((range) =>
      EditorSelection.range(
        Math.min(range.anchor, max),
        Math.min(range.head, max),
      ),
    );
    const tr = state.update({
      changes: { from: 0, to: state.doc.length, insert: text },
      selection: EditorSelection.create(ranges, state.selection.mainIndex),
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
        authorityDocumentApply.of(true),
      ],
    });
    if (view) {
      view.dispatch(tr);
      this.surface.cacheState(path, view.state);
    } else {
      this.surface.cacheState(path, tr.state);
    }
    this.surface.setSavedText(path, text);
    this.surface.clearDirty(path);
    this.surface.projectDirty(path);
    return true;
  }

  handleConflict(path: string, state: "modified" | "deleted" | null): void {
    const io = this.surface.io;
    this.surface.projectDirty(path);
    if (this.surface.currentPath() !== path) return;
    this.surface.onConflictChange?.(state !== null);
    io.setSaveStatus(
      state !== null
        ? "conflict"
        : this.surface.isDirty(path)
          ? "unsaved"
          : "saved",
    );
    io.setStatus(
      state === null
        ? null
        : state === "deleted"
          ? "! The open file was deleted from disk."
          : "! File changed on disk. Keep mine, discard, or save a conflict copy.",
    );
  }

  handleState(path: string, state: DocumentLeaseState): void {
    if (state === "clean") {
      // Finalize the write here as well as in the explicit save flow: an
      // authority-debounced autosave has no runCasSave around it. The adapter
      // that persisted holds the exact written bytes (save-time linting).
      const written = this.adapters.get(path)?.takeWritten();
      if (written) {
        const current = this.documentText(path);
        this.surface.setSavedText(path, written.text);
        if (current !== written.sent && current !== written.text) {
          // Edits landed while the write was in flight: the newer text wins.
          this.surface.markDirty(path);
          this.surface.projectDirty(path);
          return;
        }
        this.applyDocument(path, written.text, written.rev);
        this.surface.clearDirty(path);
        this.surface.projectDirty(path);
        this.surface.cancelScheduledSave(path);
        this.surface.noteSaved(path);
        return;
      }
    }
    // Keep the pane's dirty projection in step with the authority, but only
    // dispatch chrome when the verdict actually flips: the edit listener has
    // already marked a fresh edit dirty before `mutated()` reaches us.
    const dirty = state !== "clean";
    const was = this.surface.isDirty(path);
    if (dirty === was) return;
    if (dirty) this.surface.markDirty(path);
    else this.surface.clearDirty(path);
    this.surface.projectDirty(path);
  }

  /** Unmount: flush every lease, drop the external subscription and dispose a
   *  test-owned authority once the releases settle. The set stays usable. */
  dispose(): void {
    const leases = [...this.leases.values()];
    this.leases.clear();
    this.adapters.clear();
    this.externalSource?.dispose();
    this.externalSource = undefined;
    const owned = this.ownedAuthority;
    this.ownedAuthority = null;
    void Promise.allSettled(leases.map((lease) => lease.release())).finally(
      () => owned?.dispose(),
    );
  }
}

/** Controller primitives the save-flow context is assembled from. */
export interface CasSaveHost {
  leafId?: string;
  io: NoteIO;
  tracker: NoteCasTracker;
  docTarget(path: string): CasDocTarget | null;
  cacheDoc(path: string, state: EditorState): void;
  cachedState(path: string): EditorState | undefined;
  deleteCachedDoc(path: string): void;
  isDirty(path: string): boolean;
  cancelScheduledSave(path: string): void;
  markDirty(path: string): void;
  clearDirtyAfterResolution(
    path: string,
    isActive: boolean,
    emitNoteSaved: boolean,
  ): void;
  onConflictChange?: (conflict: boolean) => void;
  lease(path: string): DocumentLease | undefined;
  takeWritten(path: string): { text: string; rev: DocumentRev } | null;
  rebase(path: string, doc: string, rev: DocumentRev): void;
  read(path: string): Promise<{ content: string; rev?: string }>;
}

/** Assemble the runCasSave context: editor bookkeeping around one lease flush. */
export function createCasSaveContext(host: CasSaveHost): CasSaveContext {
  return {
    leafId: host.leafId,
    io: host.io,
    cas: host.tracker,
    getDocTarget: (path) => host.docTarget(path),
    cacheDoc: (path, state) => host.cacheDoc(path, state),
    getCachedState: (path) => host.cachedState(path),
    deleteCachedDoc: (path) => host.deleteCachedDoc(path),
    isDirtyPath: (path) => host.isDirty(path),
    cancelScheduledSave: (path) => host.cancelScheduledSave(path),
    markDirty: (path) => host.markDirty(path),
    clearDirtyAfterResolution: (path, isActive, emitNoteSaved) =>
      host.clearDirtyAfterResolution(path, isActive, emitNoteSaved),
    onConflictChange: host.onConflictChange,
    flushLease: async (path, force) => {
      const lease = host.lease(path);
      if (!lease) return null;
      if (force) await lease.resolveKeepMine();
      else await lease.flush();
      return host.takeWritten(path);
    },
    hasConflict: (path) => {
      const state = host.lease(path)?.state();
      return state === "conflict" || state === "deleted";
    },
    rebaseLease: (path, doc, rev) => host.rebase(path, doc, rev),
    refreshLeaseBaseline: async (path) => {
      const lease = host.lease(path);
      if (!lease) return;
      const payload = await host.read(path);
      lease.rebase(payload.content, payload.rev ?? lease.revision());
    },
  };
}
