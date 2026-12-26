/**
 * Boot-safe runtime entry (ADR-0150): pure graph camera/grid/wire controller
 * and activation. React leaf UI, renderer stores, benchmark drivers, and the
 * WebGL graph package stay behind the lazy `index.ts` entry.
 */
import {
  createGraphRuntimeController,
  type GraphRuntimeController,
  type GraphRuntimeOptions,
  type GraphRuntimeSnapshot,
} from "./lib/graphRuntime";
import type { GraphLeafHandle } from "./lib/graphSessionService";
import type { GraphHandlers, InteractionsContext } from "./lib/interactions";
import type { ColorContext, ThemeColors } from "./lib/themeColors";
import type { ViewTransform } from "./types";

export {
  GraphSessionService,
  type GraphLeafHandle,
  type GraphSessionCallResult,
  type GraphSessionTransport,
} from "./lib/graphSessionService";

export type {
  GraphRuntimeController,
  GraphRuntimeOptions,
  GraphRuntimeSnapshot,
} from "./lib/graphRuntime";

export interface GraphRuntimeActivation {
  readonly id: "graph";
  readonly name: "graph";
  readonly controller: GraphRuntimeController;
  getSnapshot(): GraphRuntimeSnapshot;
  getCamera(): ViewTransform;
  setCamera(camera: ViewTransform): void;
  openView(width: number, height: number): void;
  labelText(path: string, isTag: boolean): string;
  labelTextAlpha(scale: number, fadeMult?: number): number;
  wrapLabel(
    measure: (text: string) => number,
    text: string,
    maxWidth: number,
  ): string[];
  parseCssColor01(color: string): [number, number, number] | null;
  getFallbackThemeColors(): ThemeColors;
  readThemeColors(): ThemeColors;
  buildColorArray(map: number[], colorContext: ColorContext): Float32Array;
  buildAlphaArray(map: number[], colorContext: ColorContext): Float32Array;
  createInteractions(ctx: InteractionsContext): GraphHandlers;
  registerLeaf(
    tabId: string,
    handle: GraphLeafHandle,
  ): { dispose: () => void };
  reset(): void;
  dispose(): void;
}

export interface GraphRuntimeDescriptor {
  readonly id: "graph";
  readonly name: "graph";
  activate(options?: GraphRuntimeOptions): GraphRuntimeActivation;
}

export function activateGraphRuntime(
  options?: GraphRuntimeOptions,
): GraphRuntimeActivation {
  const controller = createGraphRuntimeController(options);
  return {
    id: "graph",
    name: "graph",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    getCamera: () => controller.getCamera(),
    setCamera: (camera) => controller.setCamera(camera),
    openView: (width, height) => controller.openView(width, height),
    labelText: (path, isTag) => controller.labelText(path, isTag),
    labelTextAlpha: (scale, fadeMult) =>
      controller.labelTextAlpha(scale, fadeMult),
    wrapLabel: (measure, text, maxWidth) =>
      controller.wrapLabel(measure, text, maxWidth),
    parseCssColor01: (color) => controller.parseCssColor01(color),
    getFallbackThemeColors: () => controller.getFallbackThemeColors(),
    readThemeColors: () => controller.readThemeColors(),
    buildColorArray: (map, colorContext) =>
      controller.buildColorArray(map, colorContext),
    buildAlphaArray: (map, colorContext) =>
      controller.buildAlphaArray(map, colorContext),
    createInteractions: (ctx) => controller.createInteractions(ctx),
    registerLeaf: (tabId, handle) => controller.registerLeaf(tabId, handle),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const graphRuntimeDescriptor: GraphRuntimeDescriptor = Object.freeze({
  id: "graph",
  name: "graph",
  activate: activateGraphRuntime,
});
