import {
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { ViewTabInfo } from "@workspace/views";
import { invalidateNoteCache } from "../noteIO";
import { editorControllerRegistry } from "../registry";
import type {
  NoteIO,
  SaveConflictCopyResult,
  SaveNoteOptions,
} from "./types";

export const CONFLICT_ERROR_PREFIX = "CONFLICT:";

export function isConflictError(err: unknown): boolean {
  if (
    typeof err === "object" &&
    err !== null &&
    "failure" in err &&
    typeof (err as { failure?: unknown }).failure === "object" &&
    (err as { failure?: { message?: unknown } }).failure !== null
  ) {
    const failureMessage = (err as { failure: { message?: unknown } }).failure
      .message;
    if (
      typeof failureMessage === "string" &&
      failureMessage.includes(CONFLICT_ERROR_PREFIX)
    ) {
      return true;
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  return message.includes(CONFLICT_ERROR_PREFIX);
}

export async function readNotePayload(
  io: NoteIO,
  path: string,
): Promise<{ content: string; rev?: string }> {
  if (io.readFileWithRev) {
    return io.readFileWithRev(path);
  }
  return { content: await io.readFile(path), rev: undefined };
}

export function resolveOpenState(
  io: NoteIO,
  docKey: string,
  paneId: string | undefined,
  cas: NoteCasTracker,
  liveText: string | undefined,
  isLiveDirty: boolean,
  onConflictChange?: (conflict: boolean) => void,
): {
  readPromise: Promise<{ content: string; rev?: string }>;
  inheritedConflict: boolean;
} {
  const inheritedRev =
    liveText !== undefined ? findSiblingBaselineRev(docKey, paneId) : undefined;
  const inheritedConflict =
    liveText !== undefined ? findSiblingConflict(docKey, paneId) : false;
  const initialConflict =
    liveText !== undefined ? inheritedConflict || cas.hasConflict(docKey) : false;
  onConflictChange?.(initialConflict);
  io.setSaveStatus(
    initialConflict ? "conflict" : isLiveDirty ? "unsaved" : "saved",
  );
  return {
    readPromise:
      liveText !== undefined
        ? Promise.resolve({ content: liveText, rev: inheritedRev })
        : readNotePayload(io, docKey),
    inheritedConflict,
  };
}

export async function saveNotePayload(
  io: NoteIO,
  path: string,
  content: string,
  options?: SaveNoteOptions,
): Promise<{ content?: string; rev?: string }> {
  if (io.saveFileWithRev) {
    return io.saveFileWithRev(path, content, options);
  }
  const written = await io.saveFile(path, content);
  return {
    content: typeof written === "string" ? written : undefined,
    rev: undefined,
  };
}

/** Tracks per-note CAS baseline revisions and active conflict markers. */
export class NoteCasTracker {
  private baselineRevs = new Map<string, string>();
  private conflictedPaths = new Set<string>();

  getRev(path: string): string | undefined {
    return this.baselineRevs.get(path);
  }

  setRev(path: string, rev: string): void {
    this.baselineRevs.set(path, rev);
  }

  clearRev(path: string): void {
    this.baselineRevs.delete(path);
  }

  hasConflict(path: string): boolean {
    return this.conflictedPaths.has(path);
  }

  markConflict(path: string): void {
    this.conflictedPaths.add(path);
  }

  clearConflict(path: string): void {
    this.conflictedPaths.delete(path);
  }

  rekey(from: string, to: string): void {
    const rev = this.baselineRevs.get(from);
    if (rev !== undefined) {
      this.baselineRevs.delete(from);
      this.baselineRevs.set(to, rev);
    }
    if (this.conflictedPaths.delete(from)) {
      this.conflictedPaths.add(to);
    }
  }

  delete(path: string): void {
    this.baselineRevs.delete(path);
    this.conflictedPaths.delete(path);
  }
}

export function findSiblingBaselineRev(
  path: string,
  excludePaneId?: string,
): string | undefined {
  let found: string | undefined;
  editorControllerRegistry.forEach((controller, paneId) => {
    if (found !== undefined || paneId === excludePaneId) return;
    found = controller.getBaselineRev?.(path);
  });
  return found;
}

export function findSiblingConflict(
  path: string,
  excludePaneId?: string,
): boolean {
  let conflicted = false;
  editorControllerRegistry.forEach((controller, paneId) => {
    if (conflicted || paneId === excludePaneId) return;
    if (controller.hasConflict?.(path)) conflicted = true;
  });
  return conflicted;
}

export function broadcastBaselineRev(
  path: string,
  rev: string,
  excludePaneId?: string,
): void {
  editorControllerRegistry.forEach((controller, paneId) => {
    if (paneId === excludePaneId) return;
    controller.syncBaselineRev?.(path, rev);
  });
}

export function broadcastConflictState(
  path: string,
  conflicted: boolean,
  excludePaneId?: string,
): void {
  editorControllerRegistry.forEach((controller, paneId) => {
    if (paneId === excludePaneId) return;
    controller.setConflictState?.(path, conflicted);
  });
}

export interface CasDocTarget {
  showing: boolean;
  isActive: boolean;
  state: EditorState;
  view: EditorView | null;
}

export interface CasSaveContext {
  paneId?: string;
  io: NoteIO;
  cas: NoteCasTracker;
  getDocTarget: (path: string) => CasDocTarget | null;
  cacheDoc: (path: string, state: EditorState) => void;
  getCachedState: (path: string) => EditorState | undefined;
  deleteCachedDoc: (path: string) => void;
  isDirtyPath: (path: string) => boolean;
  cancelScheduledSave: (path: string) => void;
  markDirty: (path: string) => void;
  clearDirtyAfterResolution: (
    path: string,
    isActive: boolean,
    emitNoteSaved: boolean,
  ) => void;
  onConflictChange?: (conflict: boolean) => void;
}

export async function runCasSave(
  ctx: CasSaveContext,
  path: string,
  options?: { force?: boolean },
): Promise<void> {
  const target = ctx.getDocTarget(path);
  if (!target) return;
  const { showing, isActive, state, view } = target;

  if (showing && view) ctx.cacheDoc(path, view.state);

  const sent = state.doc.toString();
  if (isActive) ctx.io.setSaveStatus("saving");
  const expectedRev =
    ctx.cas.getRev(path) ?? findSiblingBaselineRev(path, ctx.paneId) ?? null;

  try {
    const result = await saveNotePayload(ctx.io, path, sent, {
      expectedRev,
      force: options?.force === true,
    });
    const docChangedDuringSave = Boolean(
      isActive && view && view.state.doc.toString() !== sent,
    );
    if (result.rev !== undefined) {
      ctx.cas.setRev(path, result.rev);
      broadcastBaselineRev(path, result.rev, ctx.paneId);
    }
    const wasConflicted = ctx.cas.hasConflict(path);
    if (wasConflicted) {
      ctx.cas.clearConflict(path);
      broadcastConflictState(path, false, ctx.paneId);
      if (isActive) {
        ctx.onConflictChange?.(false);
        ctx.io.setStatus(null);
      }
    }

    const written = result.content;
    if (typeof written === "string" && written !== sent) {
      if (isActive && view && !docChangedDuringSave) {
        view.dispatch({
          changes: {
            from: 0,
            to: view.state.doc.length,
            insert: written,
          },
        });
        ctx.cacheDoc(path, view.state);
        ctx.cancelScheduledSave(path);
      } else {
        const cached = ctx.getCachedState(path);
        if (cached && cached.doc.toString() === sent) {
          ctx.cacheDoc(
            path,
            cached.update({
              changes: { from: 0, to: cached.doc.length, insert: written },
              annotations: [
                Transaction.remote.of(true),
                Transaction.addToHistory.of(false),
              ],
            }).state,
          );
        }
      }
    }

    const expectedCleanDoc = typeof written === "string" ? written : sent;
    const hasConcurrentEdits =
      docChangedDuringSave ||
      Boolean(isActive && view && view.state.doc.toString() !== expectedCleanDoc);

    if (!hasConcurrentEdits) {
      ctx.clearDirtyAfterResolution(path, isActive, true);
    } else if (isActive) {
      ctx.io.setSaveStatus("unsaved");
    }
  } catch (err) {
    if (isConflictError(err)) {
      ctx.cas.markConflict(path);
      broadcastConflictState(path, true, ctx.paneId);
      ctx.markDirty(path);
      ctx.cancelScheduledSave(path);
      if (isActive) {
        ctx.io.setSaveStatus("conflict");
        ctx.io.setStatus(
          "! File changed on disk. Keep mine, discard, or save a conflict copy.",
        );
        ctx.onConflictChange?.(true);
      }
      return;
    }
    console.error("[EditorView] save_file failed:", err);
    ctx.io.setStatus(`Save error: ${String(err)}`);
    if (isActive) ctx.io.setSaveStatus("unsaved");
  }
}

export async function runSaveConflictCopy(
  ctx: CasSaveContext,
  path: string,
): Promise<SaveConflictCopyResult | null> {
  if (!ctx.io.saveConflictCopy) return null;
  const target = ctx.getDocTarget(path);
  if (!target) return null;
  const { isActive, state, view } = target;
  const content = (target.showing && view ? view.state : state).doc.toString();

  try {
    const saved = await ctx.io.saveConflictCopy(path, content);
    ctx.cas.clearConflict(path);
    broadcastConflictState(path, false, ctx.paneId);
    ctx.cancelScheduledSave(path);
    ctx.clearDirtyAfterResolution(path, isActive, false);
    if (isActive) {
      ctx.onConflictChange?.(false);
      ctx.io.setSaveStatus("saved");
      ctx.io.setStatus(`Saved conflict copy: ${saved.name}`);
    }
    return saved;
  } catch (err) {
    console.error("[EditorView] save_conflict_copy failed:", err);
    ctx.io.setStatus(`Conflict copy failed: ${String(err)}`);
    if (isActive) ctx.io.setSaveStatus("conflict");
    return null;
  }
}

export async function runReloadActiveFromDisk(
  ctx: CasSaveContext,
  tab: ViewTabInfo | null,
  view: EditorView | null,
  extensions: Extension[],
  isCurrentTarget: (tabId: string, path: string) => boolean,
  setAppliedDoc: (tabId: string, docKey: string) => void,
  applyPendingMentionLinks: (path: string) => void,
  onDocumentReady?: () => void,
): Promise<void> {
  if (!tab || !view) return;
  try {
    invalidateNoteCache(tab.path);
    const { content: text, rev } = await readNotePayload(ctx.io, tab.path);
    if (!isCurrentTarget(tab.id, tab.path)) return;
    const state = EditorState.create({ doc: text, extensions });
    ctx.cacheDoc(tab.path, state);
    view.setState(state);
    setAppliedDoc(tab.id, tab.path);
    if (rev !== undefined) {
      ctx.cas.setRev(tab.path, rev);
      broadcastBaselineRev(tab.path, rev, ctx.paneId);
    }
    ctx.cas.clearConflict(tab.path);
    broadcastConflictState(tab.path, false, ctx.paneId);
    applyPendingMentionLinks(tab.path);
    onDocumentReady?.();
    ctx.clearDirtyAfterResolution(tab.path, true, false);
    ctx.onConflictChange?.(false);
    ctx.io.setSaveStatus("saved");
    ctx.io.setStatus(null);
    ctx.cancelScheduledSave(tab.path);
  } catch (err) {
    console.error("[EditorView] discardAndReload failed:", err);
    ctx.io.setStatus(`Reload failed: ${String(err)}`);
  }
}

export function runReloadTabContent(
  ctx: CasSaveContext,
  path: string,
  isAppliedPath: (path: string) => boolean,
  getView: () => EditorView | null,
  setConflictState: (path: string, conflicted: boolean) => void,
): void {
  const view = getView();
  if (isAppliedPath(path) && view) {
    invalidateNoteCache(path);
    void readNotePayload(ctx.io, path)
      .then(({ content: text, rev }) => {
        const liveView = getView();
        if (!liveView || !isAppliedPath(path)) return;
        if (rev !== undefined) {
          ctx.cas.setRev(path, rev);
          broadcastBaselineRev(path, rev, ctx.paneId);
        }
        setConflictState(path, false);
        if (liveView.state.doc.toString() !== text) {
          liveView.dispatch({
            changes: { from: 0, to: liveView.state.doc.length, insert: text },
            annotations: [
              Transaction.remote.of(true),
              Transaction.addToHistory.of(false),
            ],
          });
          ctx.cacheDoc(path, liveView.state);
        }
        ctx.clearDirtyAfterResolution(path, false, false);
        ctx.cancelScheduledSave(path);
      })
      .catch((err) => {
        console.error("[EditorController] reloadTabContent failed:", err);
      });
    return;
  }
  if (!ctx.isDirtyPath(path)) {
    ctx.deleteCachedDoc(path);
    ctx.cas.clearRev(path);
  }
}
