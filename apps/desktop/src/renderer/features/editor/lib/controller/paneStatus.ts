import type { EditorState } from "@codemirror/state";
import type { ViewServices } from "@workspace/app-api";
import type { EditorStatusStore } from "../../store/editorStatus";
import type { EditorViewServices } from "../../types";
import { computeSelectionStats } from "../selectionStats";

function requireEditorStatus(services: ViewServices): EditorStatusStore {
  const store = (services as { editorStatus?: EditorStatusStore }).editorStatus;
  if (!store) {
    throw new Error("EditorViewServices.editorStatus is required.");
  }
  return store;
}

/** Per-runtime document word/character stats worker and debounce state. */
export class EditorPaneStatus {
  private statsWorker: Worker | undefined;
  private statsRequestId = 0;
  private statsDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pendingStats = new Map<
    number,
    (stats: { words: number; characters: number }) => void
  >();

  private requestDocumentStats(
    text: string,
    done: (stats: { words: number; characters: number }) => void,
  ): void {
    if (typeof Worker === "undefined") {
      done(computeSelectionStats(text));
      return;
    }
    this.statsWorker ??= new Worker(
      new URL("./wordStats.worker.ts", import.meta.url),
      { type: "module" },
    );
    this.statsWorker.onmessage = (
      event: MessageEvent<{ id: number; words: number; characters: number }>,
    ) => {
      const callback = this.pendingStats.get(event.data.id);
      if (!callback) return;
      this.pendingStats.delete(event.data.id);
      callback({ words: event.data.words, characters: event.data.characters });
    };
    const id = ++this.statsRequestId;
    this.pendingStats.set(id, done);
    this.statsWorker.postMessage({ id, text });
  }

  /** Queue the idle document-count refresh for the focused pane. */
  queueDocStats(
    services: ViewServices,
    leafId: string | undefined,
    textOrGetter: string | (() => string),
  ): void {
    const update = () => {
      if (!leafIsActive(services, leafId)) return;
      const text =
        typeof textOrGetter === "function" ? textOrGetter() : textOrGetter;
      this.requestDocumentStats(text, (stats) => {
        if (leafIsActive(services, leafId)) {
          requireEditorStatus(services).getState().setDocStats(stats);
        }
      });
    };
    if (this.statsDebounceTimer) clearTimeout(this.statsDebounceTimer);
    this.statsDebounceTimer = setTimeout(update, 200);
  }

  /** Cancel pending timers/worker and drop pending callbacks on vault teardown. */
  dispose(): void {
    if (this.statsDebounceTimer) clearTimeout(this.statsDebounceTimer);
    this.statsDebounceTimer = undefined;
    this.statsWorker?.terminate();
    this.statsWorker = undefined;
    this.statsWorker = undefined;
    this.pendingStats.clear();
  }
}

/** The focused pane owns status/selection writes; background panes stay quiet. */
export function leafIsActive(
  services: ViewServices,
  leafId: string | undefined,
): boolean {
  return services.isActiveEditorLeaf?.(leafId) ?? true;
}

/** Publish the selection counts for the focused pane only. */
export function publishSelectionStats(
  state: EditorState,
  liveState: EditorState | undefined,
  services: ViewServices,
  leafId: string | undefined,
): void {
  if (liveState !== state || !leafIsActive(services, leafId)) return;
  const sel = state.selection.main;
  requireEditorStatus(services)
    .getState()
    .setSelectionStats(
      sel.empty
        ? null
        : computeSelectionStats(state.sliceDoc(sel.from, sel.to)),
    );
}

/** Queue the idle document-count refresh for the focused pane. */
export function queueDocStats(
  services: ViewServices,
  leafId: string | undefined,
  textOrGetter: string | (() => string),
): void {
  const paneStatus = (services as EditorViewServices).paneStatus;
  paneStatus?.queueDocStats(services, leafId, textOrGetter);
}

/** Publish document and selection counts for the focused pane only. */
export function publishStatusStats(
  state: EditorState,
  services: ViewServices,
  leafId: string | undefined,
  applySelection: (state: EditorState) => void,
): void {
  if (!leafIsActive(services, leafId)) return;
  queueDocStats(services, leafId, () => state.doc.toString());
  applySelection(state);
}
