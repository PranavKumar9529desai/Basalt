import {
  EditorState,
  Transaction,
  type Extension,
  type Text,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { DocumentRev, ViewTabInfo } from "@workspace/views";
import { isConflict } from "@workspace/utils";
import { invalidateNoteCache } from "../noteIO";
import { getEditorControllerRegistry } from "../registry";
import type { EditorController } from "./controller";
import type {
  NoteIO,
  SaveConflictCopyResult,
  SaveNoteOptions,
} from "./types";

export async function readNotePayload(io: NoteIO, path: string): Promise<{ content: string; rev?: string; viewState?: unknown }> {
  if (io.readFileWithRev) return io.readFileWithRev(path);
  return { content: await io.readFile(path), rev: undefined };
}

export async function saveNotePayload(io: NoteIO, path: string, content: string, options?: SaveNoteOptions): Promise<{ content?: string; rev?: string }> {
  if (io.saveFileWithRev) return io.saveFileWithRev(path, content, options);
  const written = await io.saveFile(path, content);
  return { content: typeof written === "string" ? written : undefined, rev: undefined };
}

function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/** Bounded head/mid/tail sample fingerprint of a text of `length`. */
function sampledFingerprint(
  length: number,
  slice: (from: number, to: number) => string,
): string {
  if (length <= 128) return fnv1aHex(slice(0, length));
  const mid = Math.floor(length / 2) - 32;
  return fnv1aHex(slice(0, 64) + slice(mid, mid + 64) + slice(length - 64, length));
}

function parseFingerprint(fingerprint: string): {
  length: number;
  hash: string;
  sample: string | undefined;
} | null {
  const [len, hash, sample] = fingerprint.split(":");
  const length = Number(len);
  if (hash === undefined || !Number.isInteger(length) || length < 0) return null;
  return { length, hash, sample };
}

/** Fingerprint of the exact text last committed to disk (length + FNV-1a
 * hash + bounded sample hash). Editing back to these bytes matches disk
 * again: dirty clears and the redundant write is skipped (ADR-0140/28). */
export function savedTextFingerprint(text: string): string {
  const sample = sampledFingerprint(text.length, (f, t) => text.slice(f, t));
  return `${text.length}:${fnv1aHex(text)}:${sample}`;
}

/** Saved-text fingerprints per note: the undo-to-saved reconciliation
 * baseline (ADR-0140/28). Baseline revisions and conflict markers live on the
 * canonical document authority, not here. */
export class NoteCasTracker {
  private savedFingerprints = new Map<string, string>();

  getSavedFingerprint(path: string): string | undefined { return this.savedFingerprints.get(path); }
  setSavedFingerprint(path: string, fingerprint: string): void { this.savedFingerprints.set(path, fingerprint); }

  /** Record `text` as the bytes now on disk for `path`. */
  setSavedText(path: string, text: string): void {
    this.savedFingerprints.set(path, savedTextFingerprint(text));
  }

  /** Length of the text last committed to disk, if a fingerprint is held. */
  getSavedLength(path: string): number | undefined {
    const saved = this.savedFingerprints.get(path);
    return saved === undefined ? undefined : parseFingerprint(saved)?.length;
  }

  /** True when `text` is byte-identical to the last text committed to disk. */
  matchesSavedText(path: string, text: string): boolean {
    const saved = this.savedFingerprints.get(path);
    if (saved === undefined) return false;
    const parsed = parseFingerprint(saved);
    // Length pre-reject: a different length gives a different fingerprint,
    // so the O(N) hash is skipped entirely.
    if (!parsed || parsed.length !== text.length) return false;
    return fnv1aHex(text) === parsed.hash;
  }

  /** Doc-side match for the edit hot path (ADR-0140/26): length + bounded
   * sample reject without materializing the doc; full hash only confirms. */
  matchesSavedDoc(path: string, doc: Text): boolean {
    const saved = this.savedFingerprints.get(path);
    if (saved === undefined) return false;
    const parsed = parseFingerprint(saved);
    if (!parsed || doc.length !== parsed.length) return false;
    if (
      parsed.sample !== undefined &&
      sampledFingerprint(doc.length, (f, t) => doc.sliceString(f, t)) !==
        parsed.sample
    ) {
      return false;
    }
    return fnv1aHex(doc.toString()) === parsed.hash;
  }

  rekey(from: string, to: string): void {
    const fingerprint = this.savedFingerprints.get(from);
    if (fingerprint !== undefined) {
      this.savedFingerprints.delete(from);
      this.savedFingerprints.set(to, fingerprint);
    }
  }

  delete(path: string): void {
    this.savedFingerprints.delete(path);
  }
}

function siblingControllers(excludeLeafId?: string): EditorController[] {
  const controllers: EditorController[] = [];
  getEditorControllerRegistry()?.forEach((controller, leafId) => {
    if (leafId !== excludeLeafId) controllers.push(controller);
  });
  return controllers;
}

/** Saved-text fingerprint of a sibling pane: undo reconciliation is an
 * editor detail, so it still travels between panes of one document. */
export function findSiblingSavedFingerprint(path: string, excludeLeafId?: string): string | undefined {
  return siblingControllers(excludeLeafId)
    .map((c) => c.getSavedFingerprint?.(path))
    .find((v) => v !== undefined);
}

export function broadcastSavedFingerprint(path: string, fingerprint: string, excludeLeafId?: string): void {
  siblingControllers(excludeLeafId).forEach((c) => c.syncSavedFingerprint?.(path, fingerprint));
}

export interface CasDocTarget {
  showing: boolean;
  isActive: boolean;
  state: EditorState;
  view: EditorView | null;
}

export interface CasSaveContext {
  leafId?: string;
  io: NoteIO;
  /** Saved-text fingerprints for undo reconciliation (authority owns CAS). */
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
  /** Flush the document's authority lease (CAS derived there) and return the
   *  exact bytes it committed. Null when this pane holds no lease. */
  flushLease: (
    path: string,
    force: boolean,
  ) => Promise<{ text: string; rev: DocumentRev } | null>;
  /** Authority conflict state for a path. */
  hasConflict: (path: string) => boolean;
  /** Re-seed the authority baseline from verified disk bytes (reload paths). */
  rebaseLease: (path: string, doc: string, rev: DocumentRev) => void;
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
  const { showing, isActive, state, view } = target;

  if (showing && view) ctx.cacheDoc(path, view.state);

  const sent = state.doc.toString();
  const wasConflicted = ctx.hasConflict(path);
  if (isActive) ctx.io.setSaveStatus("saving");

  try {
    const result = await ctx.flushLease(path, options?.force === true);
    if (!result) return;
    const written = result.text;
    const docChangedDuringSave = Boolean(
      isActive && view && view.state.doc.toString() !== sent,
    );
    if (wasConflicted && isActive) {
      ctx.onConflictChange?.(false);
      ctx.io.setStatus(null);
    }

    // Disk now holds the written (or sent) text: seed the saved fingerprint
    // BEFORE the written-text dispatch, so its listener reconciles anew.
    ctx.cas.setSavedText(path, written);
    const savedFingerprint = ctx.cas.getSavedFingerprint(path);
    if (savedFingerprint !== undefined) {
      broadcastSavedFingerprint(path, savedFingerprint, ctx.leafId);
    }
    if (written !== sent) {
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

    const currentText = (
      isActive && view ? view.state : ctx.getCachedState(path)
    )?.doc.toString();
    const hasConcurrentEdits =
      currentText !== undefined &&
      currentText !== written &&
      !ctx.cas.matchesSavedText(path, currentText);

    if (!hasConcurrentEdits) {
      ctx.clearDirtyAfterResolution(path, isActive, true);
    } else {
      // Concurrent edits landed mid-write (undo-to-saved cleared dirty
      // against the old fingerprint): disk differs, so re-dirty at doc level.
      ctx.markDirty(path);
      if (isActive) ctx.io.setSaveStatus("unsaved");
    }
  } catch (err) {
    if (isConflict(err)) {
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
    // The copy did not touch the open document: reset the lease baseline to
    // the unchanged disk bytes so the conflict clears without discarding edits.
    await ctx.refreshLeaseBaseline(path);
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
    ctx.rebaseLease(tab.path, text, rev ?? null);
    ctx.cas.setSavedText(tab.path, text);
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
        ctx.rebaseLease(path, text, rev ?? null);
        ctx.cas.setSavedText(path, text);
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
  }
}
