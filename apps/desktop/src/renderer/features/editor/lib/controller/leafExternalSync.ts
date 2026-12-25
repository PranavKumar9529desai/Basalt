import type { EditorView } from "@codemirror/view";
import {
  clearDrawingSvgCache,
  invalidateBlockWidgets,
  requestPreviewRebuild,
} from "@workspace/editor";
import type {
  FileChangeBatch,
  ViewServices,
  ViewTabInfo,
} from "@workspace/views";
import { decideReconcileAction } from "../reconcile";
import { scheduleBufferInvalidation } from "./bufferInvalidation";
import type { EditorController } from "./controller";
import { readNotePayload } from "./saveCas";
import type { NoteIO } from "./types";

/** Coalesce external batches deferred while a leaf is inactive. */
export function mergePendingBatches(
  prev: FileChangeBatch | null,
  next: FileChangeBatch,
): FileChangeBatch {
  if (!prev) return next;
  const changesByPath = new Map(prev.changes.map((c) => [c.path, c]));
  for (const change of next.changes) changesByPath.set(change.path, change);
  return {
    paths: new Set([...prev.paths, ...next.paths]),
    changes: [...changesByPath.values()],
    needsTreeRefresh: prev.needsTreeRefresh || next.needsTreeRefresh,
    truncated: prev.truncated || next.truncated,
  };
}

export interface LeafExternalSyncContext {
  readonly services: ViewServices;
  readonly controller: EditorController;
  readonly io: NoteIO;
  getTab(): ViewTabInfo;
  getView(): EditorView | null;
  isDisposed(): boolean;
  isActiveNow(): boolean;
}

/**
 * Owns external file-change, vault-tree, and indexing invalidation for one
 * Markdown leaf, deferring and coalescing work while the leaf is hidden.
 */
export class LeafExternalSync {
  private pendingExternal: FileChangeBatch | null = null;
  private pendingGlobalInvalidation = false;

  constructor(private readonly ctx: LeafExternalSyncContext) {}

  handleFileChanged(batch: FileChangeBatch): void {
    this.invalidateCachedPaths(batch);
    const view = this.ctx.getView();
    for (const changedPath of batch.paths) {
      scheduleBufferInvalidation(view, changedPath);
    }
    const truncated = batch.truncated === true;
    if (!truncated && !batch.paths.has(this.ctx.getTab().path)) return;
    if (!this.ctx.isActiveNow()) {
      this.pendingExternal = mergePendingBatches(this.pendingExternal, batch);
      return;
    }
    void this.reconcileExternalBatch(batch);
  }

  handleVaultTreeChanged(): void {
    if (!this.ctx.isActiveNow()) {
      this.pendingGlobalInvalidation = true;
      return;
    }
    const view = this.ctx.getView();
    if (!view) return;
    invalidateBlockWidgets(view);
    requestPreviewRebuild(view);
  }

  handleIndexingSettled(): void {
    if (!this.ctx.isActiveNow()) {
      this.pendingGlobalInvalidation = true;
      return;
    }
    const view = this.ctx.getView();
    if (!view) return;
    invalidateBlockWidgets(view);
  }

  async flushPending(): Promise<void> {
    if (this.ctx.isDisposed() || !this.ctx.isActiveNow()) return;
    const pendingBatch = this.pendingExternal;
    this.pendingExternal = null;
    const pendingGlobal = this.pendingGlobalInvalidation;
    this.pendingGlobalInvalidation = false;
    if (pendingBatch) {
      await this.reconcileExternalBatch(pendingBatch);
      return;
    }
    const view = this.ctx.getView();
    if (pendingGlobal && view) {
      invalidateBlockWidgets(view);
      requestPreviewRebuild(view);
    }
  }

  private invalidateCachedPaths(batch: FileChangeBatch): void {
    const openPaths = this.ctx.services.getOpenTabPaths?.();
    for (const changedPath of batch.paths) {
      if (openPaths && !openPaths.has(changedPath)) continue;
      if (this.ctx.controller.hasLease?.(changedPath)) continue;
      this.ctx.controller.invalidateDocumentPath(changedPath);
    }
  }

  private async reconcileExternalBatch(batch: FileChangeBatch): Promise<void> {
    const active = this.ctx.getTab();
    if (!active) return;
    const truncated = batch.truncated === true;
    if (!truncated && !batch.paths.has(active.path)) return;

    clearDrawingSvgCache();
    const view = this.ctx.getView();
    if (view) {
      invalidateBlockWidgets(view);
      requestPreviewRebuild(view);
    }
    if (truncated) this.ctx.controller.invalidateDocumentPath(active.path);

    if (this.ctx.controller.hasLease?.(active.path)) return;

    const change =
      batch.changes.find((c) => c.path === active.path) ??
      (truncated ? { path: active.path, kind: "modified" as const } : null);
    if (!change) return;

    if (change.kind === "deleted") {
      this.ctx.controller.setConflictState(
        active.path,
        true,
        "! The open file was deleted from disk.",
      );
      return;
    }

    let diskPayload: { content: string; rev?: string };
    try {
      diskPayload = await readNotePayload(this.ctx.io, active.path);
    } catch (err) {
      console.error("[EditorView] reconcile read failed:", err);
      return;
    }

    const latest = this.ctx.getTab();
    if (
      this.ctx.isDisposed() ||
      latest.id !== active.id ||
      latest.path !== active.path
    ) {
      return;
    }

    const currentDoc = this.ctx.controller.getCachedDocText(active.id);
    const action = decideReconcileAction(
      currentDoc,
      diskPayload.content,
      this.ctx.controller.isDirty(active.id),
    );

    if (action === "ignore") {
      if (diskPayload.rev !== undefined) {
        this.ctx.controller.syncBaselineRev(active.path, diskPayload.rev);
      }
      return;
    }
    if (action === "conflict") {
      this.ctx.controller.setConflictState(
        active.path,
        true,
        "! File changed externally. Keep mine, discard, or save a conflict copy.",
      );
      return;
    }
    await this.ctx.controller.reloadActiveFromDisk();
  }
}
