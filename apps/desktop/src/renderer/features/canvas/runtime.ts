/**
 * Boot-safe runtime entry (ADR-0150): pure canvas controller (guidelines,
 * snapping, alignment, scene/camera helpers) and activation. DOM views,
 * renderers, chrome, clipboard, and endpoint IO stay behind the lazy
 * `index.ts` entry.
 */
import type {
  BasaltView,
  BasaltViewDescriptor,
  ViewMountContext,
  ViewStateUpdateMeta,
} from "@workspace/app-api";
import { LEAF_EXTENSIONS } from "@workspace/utils/pure";
import {
  createCanvasRuntimeController,
  type CanvasRuntimeController,
  type CanvasRuntimeOptions,
} from "./lib/canvasRuntime";
import type { GuidelinesState } from "./lib/guidelines";
import type { CanvasNativeViewServices } from "./viewTypes";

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

function createLazyNativeCanvasView(
  services: CanvasNativeViewServices,
): BasaltView {
  let inner: BasaltView | null = null;
  let containerEl: HTMLElement | null = null;
  let ctx: ViewMountContext | null = null;
  let latestState: unknown;
  let hasState = false;
  let latestMeta: ViewStateUpdateMeta | undefined;
  let visible = true;
  let loading = false;
  let disposed = false;

  const ensure = (): void => {
    if (inner || loading || disposed || !containerEl || !ctx) return;
    loading = true;
    const mountEl = containerEl;
    const mountCtx = ctx;
    void import("./index").then(
      (mod) => {
        loading = false;
        const view = mod.createNativeCanvasView(services);
        if (disposed || !containerEl || !ctx) {
          view.dispose();
          return;
        }
        inner = view;
        view.mount(mountEl, mountCtx);
        if (!visible) view.onHide?.();
        if (hasState) view.updateState?.(latestState, latestMeta);
      },
      (error: unknown) => {
        loading = false;
        console.error("[canvas] failed to load view:", error);
      },
    );
  };

  return {
    type: "canvas",
    mount(el: HTMLElement, mountCtx: ViewMountContext): void {
      if (disposed) return;
      containerEl = el;
      ctx = mountCtx;
      ensure();
    },
    updateState(state: unknown, meta?: ViewStateUpdateMeta): void {
      latestState = state;
      latestMeta = meta;
      hasState = true;
      inner?.updateState?.(state, meta);
    },
    onShow(): void {
      visible = true;
      inner?.onShow?.();
    },
    onHide(): void {
      visible = false;
      inner?.onHide?.();
    },
    getViewState(): unknown {
      return inner?.getViewState?.();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      inner?.dispose();
      inner = null;
      containerEl = null;
      ctx = null;
    },
  };
}

export function createCanvasViewDescriptor(
  services: CanvasNativeViewServices = {},
): BasaltViewDescriptor {
  return {
    type: "canvas",
    glyph: "layout-dashboard",
    name: "Canvas",
    placement: "both",
    extensions: [...LEAF_EXTENSIONS.canvas],
    dataMode: "text",
    headerMode: "overlay",
    leafSurface: "canvas",
    canRename: true,
    createView: () => createLazyNativeCanvasView(services),
  };
}
