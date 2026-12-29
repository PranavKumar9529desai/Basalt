/**
 * Boot-safe runtime entry (ADR-0150): pure canvas controller (guidelines,
 * snapping, alignment, scene/camera helpers) and activation. DOM views,
 * renderers, chrome, clipboard, and endpoint IO stay behind the lazy
 * `index.ts` entry.
 */
import type { BasaltView, BasaltViewDescriptor } from "@workspace/app-api";
import { LEAF_EXTENSIONS } from "@workspace/utils/pure";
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
export { canvasCommandDeclarations as createCanvasCommandDeclarations } from "./lib/commands";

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

export const CANVAS_VIEW_DESCRIPTOR_META: Omit<
  BasaltViewDescriptor,
  "createView"
> = Object.freeze({
  type: "canvas",
  glyph: "layout-dashboard",
  name: "Canvas",
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.canvas],
  dataMode: "text",
  headerMode: "overlay",
  leafSurface: "canvas",
  canRename: true,
});

export function createCanvasViewDescriptor(
  createView: () => BasaltView,
): BasaltViewDescriptor {
  return { ...CANVAS_VIEW_DESCRIPTOR_META, createView };
}
