/**
 * Boot-safe runtime entry (ADR-0150): pure canvas controller (guidelines,
 * snapping, alignment, scene/camera helpers) and activation. DOM views,
 * renderers, chrome, clipboard, and endpoint IO stay behind the lazy
 * `index.ts` entry.
 */
import {
  createCanvasRuntimeController,
  type CanvasRuntimeController,
  type CanvasRuntimeOptions,
} from "./lib/canvasRuntime";
import type { GuidelinesState } from "./lib/guidelines";

export type { CanvasRuntimeController, CanvasRuntimeOptions } from "./lib/canvasRuntime";
export {
  createCanvasFeatureState,
  installCanvasFeatureState,
  type CanvasFeatureState,
} from "./lib/canvasFeatureState";

export interface CanvasRuntimeActivation {
  readonly id: "canvas";
  readonly name: "canvas";
  readonly controller: CanvasRuntimeController;
  getGuidelines(): GuidelinesState;
  setGuidelines(guidelines: GuidelinesState): void;
  clearGuidelines(): void;
  reset(): void;
  dispose(): void;
}

export interface CanvasRuntimeDescriptor {
  readonly id: "canvas";
  readonly name: "canvas";
  activate(options?: CanvasRuntimeOptions): CanvasRuntimeActivation;
}

export function activateCanvasRuntime(
  options?: CanvasRuntimeOptions,
): CanvasRuntimeActivation {
  const controller = createCanvasRuntimeController(options);
  return {
    id: "canvas",
    name: "canvas",
    controller,
    getGuidelines: () => controller.getGuidelines(),
    setGuidelines: (guidelines) => controller.setGuidelines(guidelines),
    clearGuidelines: () => controller.clearGuidelines(),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const canvasRuntimeDescriptor: CanvasRuntimeDescriptor = Object.freeze({
  id: "canvas",
  name: "canvas",
  activate: activateCanvasRuntime,
});
