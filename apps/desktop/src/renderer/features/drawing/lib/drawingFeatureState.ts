import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  createDarkCanvasColorMapper,
  createDarkCanvasMappingState,
  type DarkCanvasColorMapper,
  type DarkCanvasMappingState,
} from "./darkCanvasColorMath";

/** Vault-runtime-owned drawing interaction state (active Excalidraw API,
 * dark-canvas mapper/gating, library seed latch, SVG export queue). */
export interface DrawingFeatureState {
  activeDrawing: ExcalidrawImperativeAPI | null;
  librariesSeeded: boolean;
  readonly colorMapper: DarkCanvasColorMapper;
  readonly mappingState: DarkCanvasMappingState;
  activeSvgExports: number;
  readonly svgExportWaiters: Array<() => void>;
  reset(): void;
  dispose(): void;
}

export function createDrawingFeatureState(): DrawingFeatureState {
  const state: DrawingFeatureState = {
    activeDrawing: null,
    librariesSeeded: false,
    colorMapper: createDarkCanvasColorMapper(),
    mappingState: createDarkCanvasMappingState(),
    activeSvgExports: 0,
    svgExportWaiters: [],
    reset(): void {
      state.activeDrawing = null;
      state.librariesSeeded = false;
      state.colorMapper.clearCache();
      state.mappingState.reset();
      state.activeSvgExports = 0;
      state.svgExportWaiters.length = 0;
    },
    dispose(): void {
      state.reset();
    },
  };
  return state;
}

let activeDrawingState: DrawingFeatureState | null = createDrawingFeatureState();

/** Install the active vault runtime's drawing state; null clears it. */
export function installDrawingFeatureState(
  state: DrawingFeatureState | null,
): void {
  activeDrawingState = state;
}

export function getDrawingFeatureState(): DrawingFeatureState | null {
  return activeDrawingState;
}
