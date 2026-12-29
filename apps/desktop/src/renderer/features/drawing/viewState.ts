import type { SceneSnapshot } from "./lib/scene";
import type { ExcalidrawSceneData } from "./types";

export interface DrawingViewportState {
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
}

function readStateRecord(state: unknown): Record<string, unknown> {
  return state && typeof state === "object"
    ? (state as Record<string, unknown>)
    : {};
}

export function readDrawingPath(state: unknown): string {
  const value = readStateRecord(state).path;
  return typeof value === "string" ? value : "";
}

export function readDrawingDocEpoch(state: unknown): number {
  const value = readStateRecord(state).docEpoch;
  return typeof value === "number" ? value : 0;
}

export function viewportFromDrawingViewState(
  state: unknown,
): DrawingViewportState | null {
  const viewState = readStateRecord(state).viewState;
  if (
    viewState &&
    typeof viewState === "object" &&
    "type" in viewState &&
    viewState.type === "drawing" &&
    "scrollX" in viewState &&
    typeof viewState.scrollX === "number" &&
    "scrollY" in viewState &&
    typeof viewState.scrollY === "number" &&
    "zoom" in viewState &&
    typeof viewState.zoom === "number"
  ) {
    return {
      scrollX: viewState.scrollX,
      scrollY: viewState.scrollY,
      zoom: { value: viewState.zoom },
    };
  }
  return null;
}

export function applyDrawingViewport(
  sceneData: SceneSnapshot,
  viewport: DrawingViewportState | null,
): Partial<ExcalidrawSceneData> {
  if (!viewport) return sceneData;
  return {
    ...sceneData,
    appState: {
      ...sceneData.appState,
      scrollX: viewport.scrollX,
      scrollY: viewport.scrollY,
      zoom: viewport.zoom,
    },
  };
}
