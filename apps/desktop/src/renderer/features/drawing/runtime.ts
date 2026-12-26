/**
 * Boot-safe runtime entry (ADR-0150): pure drawing scene/color controller and
 * activation. Excalidraw, React views, export UI, and clipboard wiring stay
 * behind the lazy `index.ts` entry.
 */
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
