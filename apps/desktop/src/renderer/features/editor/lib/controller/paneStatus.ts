import type { EditorState } from "@codemirror/state";
import type { ViewServices, WorkingCopyRegistry } from "@workspace/views";
import type { IDisposable } from "@workspace/ui";
import { useEditorStatusStore } from "../../store/editorStatus";
import { computeSelectionStats } from "../selectionStats";
import { getEditorControllerRegistry } from "../registry";

let statsWorker: Worker | undefined;
let statsRequestId = 0;
let statsDebounceTimer: ReturnType<typeof setTimeout> | undefined;
const pendingStats = new Map<number, (stats: { words: number; characters: number }) => void>();

function requestDocumentStats(text: string, done: (stats: { words: number; characters: number }) => void): void {
  if (typeof Worker === "undefined") {
    done(computeSelectionStats(text));
    return;
  }
  statsWorker ??= new Worker(new URL("./wordStats.worker.ts", import.meta.url), { type: "module" });
  statsWorker.onmessage = (event: MessageEvent<{ id: number; words: number; characters: number }>) => {
    const callback = pendingStats.get(event.data.id);
    if (!callback) return;
    pendingStats.delete(event.data.id);
    callback({ words: event.data.words, characters: event.data.characters });
  };
  const id = ++statsRequestId;
  pendingStats.set(id, done);
  statsWorker.postMessage({ id, text });
}

/** The focused pane owns status/selection writes; background panes stay quiet. */
export function paneIsActive(
  services: ViewServices,
  paneId: string | undefined,
): boolean {
  return services.isActiveEditorPane?.(paneId) ?? true;
}

/** Register this pane's dirty/flush surface with the app-wide working-copy registry. */
export function registerWorkingCopy(
  registry: WorkingCopyRegistry | undefined,
  options: {
    paneId?: string;
    anonymousId: number;
    path: () => string;
    isDirty: () => boolean;
    dirtyPaths: () => string[];
  },
): IDisposable {
  if (!registry) return { dispose: () => {} };
  return registry.register({
    id: options.paneId
      ? `editor:${options.paneId}`
      : `editor:anonymous:${options.anonymousId}`,
    get path() {
      return options.path();
    },
    isDirty: options.isDirty,
    flush: async () => {
      const editors = getEditorControllerRegistry();
      if (!editors) return;
      await Promise.all(
        options
          .dirtyPaths()
          .map((path) => editors.savePath(path, options.paneId)),
      );
    },
  });
}

/** Publish the selection counts for the focused pane only. */
export function publishSelectionStats(
  state: EditorState,
  liveState: EditorState | undefined,
  services: ViewServices,
  paneId: string | undefined,
): void {
  if (liveState !== state || !paneIsActive(services, paneId)) return;
  const sel = state.selection.main;
  useEditorStatusStore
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
  paneId: string | undefined,
  textOrGetter: string | (() => string),
): void {
  const update = () => {
    if (!paneIsActive(services, paneId)) return;
    const text =
      typeof textOrGetter === "function" ? textOrGetter() : textOrGetter;
    requestDocumentStats(text, (stats) => {
      if (paneIsActive(services, paneId)) useEditorStatusStore.getState().setDocStats(stats);
    });
  };
  if (statsDebounceTimer) clearTimeout(statsDebounceTimer);
  statsDebounceTimer = setTimeout(update, 200);
}

/** Publish document and selection counts for the focused pane only. */
export function publishStatusStats(
  state: EditorState,
  services: ViewServices,
  paneId: string | undefined,
  applySelection: (state: EditorState) => void,
): void {
  if (!paneIsActive(services, paneId)) return;
  queueDocStats(services, paneId, () => state.doc.toString());
  applySelection(state);
}
