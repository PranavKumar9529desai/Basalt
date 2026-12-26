import { EditorSelection, Transaction, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  isDocumentConflictError,
  savedTextFingerprint,
  type DocumentAuthority,
  type DocumentLease,
  type DocumentLeaseState,
  type DocumentRev,
  type LeafAdapter,
  type LeafPersistCas,
  type SavedTextDocument,
} from "@workspace/app-api";
import type { FileChangeBatch } from "@workspace/app-api";
import { AUTOSAVE_DEBOUNCE_MS } from "../saveManager";
import { readNotePayload, saveNotePayload } from "./saveCas";
import { authorityDocumentApply } from "./viewEvents";
import type { NoteIO } from "./types";

/**
 * Editor-side primitives the lease set drives. The controller supplies them
 * as closures so the CM6 details stay in the controller and the lease and
 * adapter bookkeeping lives here (ADR-0140 decision 44, #510).
 */
export interface MarkdownDocumentSurface {
  io: NoteIO;
  /** Host-owned authority injected by the runtime (`ViewServices.documentAuthority`). */
  sharedAuthority(): DocumentAuthority | undefined;
  /** Path the store currently names (status/banner target). */
  currentPath(): string | null;
  /** Path the live view is rendering. */
  appliedPath(): string | null;
  liveView(): EditorView | null;
  cachedState(path: string): EditorState | undefined;
  cachedText(path: string): string | undefined;
  cacheState(path: string, state: EditorState): void;
  noteSaved(path: string): void;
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

  constructor(io: NoteIO, path: string, host: MarkdownDocumentLeases) {
    this.io = io;
    this.path = path;
    this.host = host;
  }

  serialize(): string {
    return this.host.documentText(this.path) ?? "";
  }

  async load(): Promise<{
    doc: string;
    rev: DocumentRev;
    fingerprint?: string;
  }> {
    const payload = await readNotePayload(this.io, this.path);
    return {
      doc: payload.content,
      rev: payload.rev ?? null,
      ...(payload.fingerprint !== undefined
        ? { fingerprint: payload.fingerprint }
        : {}),
    };
  }

  fingerprint(doc: string): string {
    return savedTextFingerprint(doc);
  }

  async persist(
    doc: string,
    cas: LeafPersistCas,
  ): Promise<{ rev: DocumentRev; written: string }> {
    const result = await saveNotePayload(this.io, this.path, doc, {
      expectedRev: cas.expected,
      force: cas.force,
    });
    return {
      rev: result?.rev ?? cas.expected,
      written: typeof result?.content === "string" ? result.content : doc,
    };
  }

  apply(doc: string, rev: DocumentRev): boolean {
    return this.host.applyDocument(this.path, doc, rev);
  }

  onSaved(
    doc: string,
    rev: DocumentRev,
    context?: { sent: string; own: boolean },
  ): boolean {
    return this.host.handleSaved(
      this.path,
      doc,
      rev,
      context?.sent,
      context?.own ?? false,
    );
  }

  onConflict(state: "modified" | "deleted" | null): void {
    this.host.handleConflict(this.path, state);
  }

  onStateChange(state: DocumentLeaseState): void {
    this.host.handleState(this.path, state);
  }

  /** Move this adapter with a rename. */
  rename(to: string): void {
    this.path = to;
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
  private readonly leases = new Map<string, DocumentLease>();
  private readonly adapters = new Map<string, MarkdownLeafAdapter>();
  /** Last dirty verdict pushed to the pane projection, for edit/states dedupe. */
  private readonly projectedDirty = new Map<string, boolean>();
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
    if (!shared) {
      throw new Error(
        "MarkdownDocumentLeases requires an injected DocumentAuthority (ViewServices.documentAuthority).",
      );
    }
    return shared;
  }

  /** Register this pane as a lease holder, seeded with the already-read disk
   *  state. A later pane on the same path inherits the shared baseline. */
  acquire(
    path: string,
    seed: { doc: string; rev: DocumentRev; fingerprint?: string },
  ): DocumentLease {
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

  matchesSavedDoc(path: string, doc: SavedTextDocument): boolean {
    return this.leases.get(path)?.matchesSavedDoc(doc) ?? false;
  }

  matchesSavedText(path: string, text: string): boolean {
    return this.leases.get(path)?.matchesSavedText(text) ?? false;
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

  /** Unmount/close: flush under CAS, then unregister. */
  release(path: string): Promise<void> {
    const lease = this.leases.get(path);
    if (!lease) return Promise.resolve();
    this.leases.delete(path);
    this.adapters.delete(path);
    this.projectedDirty.delete(path);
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
    this.projectedDirty.delete(path);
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
    const projected = this.projectedDirty.get(from);
    if (projected !== undefined) {
      this.projectedDirty.delete(from);
      this.projectedDirty.set(to, projected);
    }
    this.authority().rekey(from, to);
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

  /**
   * Apply authority bytes as a remote transaction. The selection is clamped
   * into the new document (no history, same shape as the sibling-broadcast
   * path), so a reload stays out of undo history.
   */
  applyDocument(path: string, text: string, _rev: DocumentRev): boolean {
    const view = this.surface.appliedPath() === path
      ? this.surface.liveView()
      : null;
    const state = view?.state ?? this.surface.cachedState(path);
    if (!state) return false;
    if (state.doc.toString() === text) {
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
    this.surface.projectDirty(path);
    return true;
  }

  /** One pane notification after a write settles (own write or sibling
   *  adoption): apply the written bytes, cache, project status, emit saved. */
  handleSaved(
    path: string,
    text: string,
    rev: DocumentRev,
    sent: string | undefined,
    own: boolean,
  ): boolean {
    const view = this.surface.appliedPath() === path
      ? this.surface.liveView()
      : null;
    const state = view?.state ?? this.surface.cachedState(path);
    if (!state) return false;
    const current = state.doc.toString();
    if (own && sent !== undefined && current !== sent && current !== text) {
      // Edits landed while the write was in flight: the newer text wins and
      // the authority will re-dirty/re-save it.
      this.projectedDirty.set(path, true);
      this.surface.projectDirty(path);
      return true;
    }
    if (!this.applyDocument(path, text, rev)) return false;
    this.projectedDirty.set(path, false);
    this.surface.projectDirty(path);
    if (own) this.surface.noteSaved(path);
    return true;
  }

  handleConflict(path: string, state: "modified" | "deleted" | null): void {
    const io = this.surface.io;
    if (this.surface.currentPath() !== path) return;
    this.surface.onConflictChange?.(state !== null);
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
      const was = this.projectedDirty.get(path) ?? false;
      if (!was) return;
      this.projectedDirty.set(path, false);
      this.surface.projectDirty(path);
      return;
    }
    if (this.projectedDirty.get(path) === true) return;
    this.projectedDirty.set(path, true);
    // Keep the pane's status bar projection in step with the authority.
    this.surface.projectDirty(path);
  }

  /** Unmount: flush every lease and drop the external subscription. The set
   *  stays usable while the injected authority remains owned by the runtime. */
  dispose(): void {
    const leases = [...this.leases.values()];
    this.leases.clear();
    this.adapters.clear();
    this.projectedDirty.clear();
    this.externalSource?.dispose();
    this.externalSource = undefined;
    void Promise.allSettled(leases.map((lease) => lease.release()));
  }
}
