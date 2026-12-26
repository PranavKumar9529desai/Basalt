import {
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { DocumentRev, ViewTabInfo } from "@workspace/app-api";
import { isConflict } from "@workspace/utils";
import type {
  NoteIO,
  SaveConflictCopyResult,
  SaveNoteOptions,
} from "./types";

export { savedTextFingerprint } from "@workspace/app-api";

export interface NoteReadPayload {
  content: string;
  rev?: string;
  viewState?: unknown;
  fingerprint?: string;
}

export async function readNotePayload(
  io: NoteIO,
  path: string,
): Promise<NoteReadPayload> {
  if (io.readFileWithRev) return io.readFileWithRev(path);
  return { content: await io.readFile(path), rev: undefined };
}

export async function saveNotePayload(
  io: NoteIO,
  path: string,
  content: string,
  options?: SaveNoteOptions,
): Promise<{ content?: string; rev?: string }> {
  if (io.saveFileWithRev) return io.saveFileWithRev(path, content, options);
  const written = await io.saveFile(path, content);
  return {
    content: typeof written === "string" ? written : undefined,
    rev: undefined,
  };
}

export interface CasDocTarget {
  showing: boolean;
  isActive: boolean;
  state: EditorState;
  view: EditorView | null;
}

export interface CasSaveContext {
  io: NoteIO;
  getDocTarget: (path: string) => CasDocTarget | null;
  cacheDoc: (path: string, state: EditorState) => void;
  deleteCachedDoc: (path: string) => void;
  isDirtyPath: (path: string) => boolean;
  markDirty: (path: string) => void;
  clearDirtyAfterResolution: (
    path: string,
    isActive: boolean,
    emitNoteSaved: boolean,
  ) => void;
  onConflictChange?: (conflict: boolean) => void;
  /** Flush the document's authority lease (CAS derived there). Resolves
   *  false when this pane holds no lease for the path. */
  flushLease: (path: string, force: boolean) => Promise<boolean>;
  /** Authority conflict state for a path. */
  hasConflict: (path: string) => boolean;
  /** Re-seed the authority baseline from verified disk bytes (reload paths). */
  rebaseLease: (
    path: string,
    doc: string,
    rev: DocumentRev,
    fingerprint?: string,
  ) => void;
  /** Re-read disk and reset the lease baseline without touching the editor
   *  (a conflict copy leaves the on-disk document unchanged). */
  refreshLeaseBaseline: (path: string) => Promise<void>;
}

export async function runCasSave(
  ctx: CasSaveContext,
  path: string,
  options?: { force?: boolean },
): Promise<void> {
  const target = ctx.getDocTarget(path);
  if (!target) return;
  const { showing, isActive, view } = target;

  if (showing && view) ctx.cacheDoc(path, view.state);

  const wasConflicted = ctx.hasConflict(path);
  if (isActive) ctx.io.setSaveStatus("saving");

  try {
    const flushed = await ctx.flushLease(path, options?.force === true);
    if (!flushed) return;
    // The authority lease settlement already delivered the written bytes and
    // revision to the pane callback; only conflict UI state remains here.
    if (wasConflicted && isActive) {
      ctx.onConflictChange?.(false);
      ctx.io.setStatus(null);
    }
  } catch (err) {
    if (isConflict(err)) {
      ctx.markDirty(path);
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
    // The copy did not touch the open document: reset the lease baseline to
    // the unchanged disk bytes so the conflict clears without discarding edits.
    await ctx.refreshLeaseBaseline(path);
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
    ctx.io.invalidateNoteCache?.(tab.path);
    const { content: text, rev, fingerprint } = await readNotePayload(
      ctx.io,
      tab.path,
    );
    if (!isCurrentTarget(tab.id, tab.path)) return;
    const state = EditorState.create({ doc: text, extensions });
    ctx.cacheDoc(tab.path, state);
    view.setState(state);
    setAppliedDoc(tab.id, tab.path);
    ctx.rebaseLease(tab.path, text, rev ?? null, fingerprint);
    applyPendingMentionLinks(tab.path);
    onDocumentReady?.();
    ctx.clearDirtyAfterResolution(tab.path, true, false);
    ctx.onConflictChange?.(false);
    ctx.io.setSaveStatus("saved");
    ctx.io.setStatus(null);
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
    ctx.io.invalidateNoteCache?.(path);
    void readNotePayload(ctx.io, path)
      .then(({ content: text, rev, fingerprint }) => {
        const liveView = getView();
        if (!liveView || !isAppliedPath(path)) return;
        ctx.rebaseLease(path, text, rev ?? null, fingerprint);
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
      })
      .catch((err) => {
        console.error("[EditorController] reloadTabContent failed:", err);
      });
    return;
  }
  if (!ctx.isDirtyPath(path)) {
    ctx.deleteCachedDoc(path);
  }
}
