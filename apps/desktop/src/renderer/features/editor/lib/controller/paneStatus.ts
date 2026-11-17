import type { EditorState } from "@codemirror/state";
import type { ViewServices, WorkingCopyRegistry } from "@workspace/views";
import type { IDisposable } from "@workspace/ui";
import { useEditorStatusStore } from "../../store/editorStatus";
import { computeSelectionStats } from "../selectionStats";
import { editorControllerRegistry } from "../registry";

/** The focused pane owns status/selection writes; background panes stay quiet. */
export function paneIsActive(
  services: ViewServices,
  paneId: string | undefined,
): boolean {
  return services.isActiveEditorPane?.(paneId) ?? true;
}

/** Register this pane's dirty/flush surface with the app-wide working-copy registry. */
export function registerWorkingCopy(
  registry: WorkingCopyRegistry,
  options: {
    paneId?: string;
    anonymousId: number;
    path: () => string;
    isDirty: () => boolean;
    dirtyPaths: () => string[];
  },
): IDisposable {
  return registry.register({
    id: options.paneId
      ? `editor:${options.paneId}`
      : `editor:anonymous:${options.anonymousId}`,
    get path() {
      return options.path();
    },
    isDirty: options.isDirty,
    flush: async () => {
      await Promise.all(
        options
          .dirtyPaths()
          .map((path) =>
            editorControllerRegistry.savePath(path, options.paneId),
          ),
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
  text: string,
): void {
  const update = () => {
    if (!paneIsActive(services, paneId)) return;
    useEditorStatusStore.getState().setDocStats(computeSelectionStats(text));
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(update, { timeout: 500 });
  } else {
    setTimeout(update, 0);
  }
}

/** Publish document and selection counts for the focused pane only. */
export function publishStatusStats(
  state: EditorState,
  services: ViewServices,
  paneId: string | undefined,
  applySelection: (state: EditorState) => void,
): void {
  if (!paneIsActive(services, paneId)) return;
  useEditorStatusStore.getState().setDocStats(computeSelectionStats(state.doc));
  applySelection(state);
}
