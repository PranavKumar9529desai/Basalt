/**
 * Boot-safe runtime entry (ADR-0150): pure drawing scene/color controller and
 * activation. Excalidraw, the native drawing view, export UI, and clipboard
 * wiring stay behind the lazy `index.ts` entry.
 */
import type { BasaltViewDescriptor, ViewFactory } from "@workspace/app-api";
import { LEAF_EXTENSIONS } from "@workspace/utils/pure";
import {
  createDrawingRuntimeController,
  type DrawingRuntimeController,
  type DrawingRuntimeOptions,
  type DrawingRuntimeSnapshot,
} from "./lib/drawingRuntime";
import type { SceneSnapshot } from "./lib/scene";

export {
  createDrawingFeatureState,
  installDrawingFeatureState,
  type DrawingFeatureState,
} from "./lib/drawingFeatureState";
export type {
  DrawingRuntimeController,
  DrawingRuntimeOptions,
  DrawingRuntimeSnapshot,
} from "./lib/drawingRuntime";

export interface DrawingRuntimeActivation {
  readonly id: "drawing";
  readonly name: "drawing";
  readonly controller: DrawingRuntimeController;
  getSnapshot(): DrawingRuntimeSnapshot;
  observeScene(snapshot: SceneSnapshot): boolean;
  setDarkCanvasMapping(active: boolean): void;
  reset(): void;
  dispose(): void;
}

export interface DrawingRuntimeDescriptor {
  readonly id: "drawing";
  readonly name: "drawing";
  activate(options?: DrawingRuntimeOptions): DrawingRuntimeActivation;
}

export function activateDrawingRuntime(
  options?: DrawingRuntimeOptions,
): DrawingRuntimeActivation {
  const controller = createDrawingRuntimeController(options);
  return {
    id: "drawing",
    name: "drawing",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    observeScene: (snapshot) => controller.observeScene(snapshot),
    setDarkCanvasMapping: (active) => controller.setDarkCanvasMapping(active),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const drawingRuntimeDescriptor: DrawingRuntimeDescriptor = Object.freeze({
  id: "drawing",
  name: "drawing",
  activate: activateDrawingRuntime,
});

export const DEFAULT_DRAWING_IDLE_SHED_MS = 5 * 60_000;

export const DRAWING_VIEW_DESCRIPTOR_META: Omit<
  BasaltViewDescriptor,
  "createView"
> = Object.freeze({
  type: "drawing",
  glyph: "excalidraw",
  name: "Drawing",
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.drawing],
  dataMode: "text",
  canRename: true,
  idleShedMs: DEFAULT_DRAWING_IDLE_SHED_MS,
});

export function createDrawingViewDescriptor(
  createView: ViewFactory,
): BasaltViewDescriptor {
  return { ...DRAWING_VIEW_DESCRIPTOR_META, createView };
}
