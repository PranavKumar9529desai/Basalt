import {
  emitGraphError,
  emitGraphFrame,
  getGraphFrameSeq,
  graphBenchHandle,
  nextGraphFrame,
  resetGraphBenchState,
  type GraphBenchHandle,
} from "./benchState";
import { applyCameraKey, clearCameraKeys, createCameraKeys, type CameraKeys } from "./cameraKeys";
import { createCameraMotion, type CameraMotion } from "./cameraMotion";
import { noteExcerpt } from "./excerpt";
import { centerGravity, linkStrength, repelForce, sliderForce } from "./forces";
import {
  MAX_SCALE,
  MIN_SCALE,
  buildArrows,
  centerView,
  fitCoreView,
  fitView,
  isDefaultCamera,
  openView,
  toScreen,
  toWorld,
} from "./geometry";
import {
  graphLeafRegistry,
  type GraphLeafHandle,
} from "./graphLeafRegistry";
import {
  decodeGraphSessionOpen,
  decodeGraphSessionStep,
} from "./graphSessionWire";
import {
  createInteractions,
  type GraphHandlers,
  type InteractionsContext,
} from "./interactions";
import { labelText, labelTextAlpha, wrapLabel } from "./labels";
import { SpatialGrid } from "./spatialGrid";
import {
  FALLBACK_COLORS,
  buildAlphaArray,
  buildColorArray,
  parseCssColor01,
  readThemeColors,
  type ColorContext,
  type ThemeColors,
} from "./themeColors";
import { nextZoomScale, wheelPixels } from "./zoom";
import type { GraphFrame, ViewTransform } from "../types";

export interface GraphRuntimeOptions {
  camera?: ViewTransform;
  gridCellSize?: number;
}

export interface GraphRuntimeSnapshot {
  readonly camera: ViewTransform;
  readonly keys: CameraKeys;
  readonly motion: CameraMotion;
  readonly leafCount: number;
}

/**
 * Vault-scoped pure graph controller: camera math/intent, key state, spatial
 * picking, wire decoding, excerpt extraction, leaf handle registration, and
 * the bench frame seam. React/WebGL rendering and feature stores stay behind
 * the lazy `index.ts` entry.
 */
export class GraphRuntimeController {
  private camera: ViewTransform;
  private keys: CameraKeys = createCameraKeys();
  private motion: CameraMotion;
  private grid: SpatialGrid;
  private readonly gridCellSize: number;
  private readonly leafDisposers = new Map<string, { dispose: () => void }>();
  private disposed = false;

  constructor(options: GraphRuntimeOptions = {}) {
    this.camera = {
      scale: options.camera?.scale ?? 1,
      ox: options.camera?.ox ?? 0,
      oy: options.camera?.oy ?? 0,
    };
    this.motion = createCameraMotion(this.camera);
    this.gridCellSize = options.gridCellSize ?? 50;
    this.grid = new SpatialGrid(this.gridCellSize);
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getSnapshot(): GraphRuntimeSnapshot {
    return {
      camera: this.camera,
      keys: this.keys,
      motion: this.motion,
      leafCount: this.leafDisposers.size,
    };
  }

  getCamera(): ViewTransform {
    return this.camera;
  }

  setCamera(camera: ViewTransform): void {
    if (!this.active) return;
    this.camera = { scale: camera.scale, ox: camera.ox, oy: camera.oy };
    this.motion = createCameraMotion(this.camera);
  }

  isDefaultCamera(): boolean {
    return isDefaultCamera(this.camera);
  }

  toScreen(wx: number, wy: number): [number, number] {
    return toScreen(wx, wy, this.camera);
  }

  toWorld(sx: number, sy: number): [number, number] {
    return toWorld(sx, sy, this.camera);
  }

  openView(width: number, height: number): void {
    if (!this.active) return;
    openView(this.camera, width, height);
    this.motion = createCameraMotion(this.camera);
  }

  fitView(
    positions: Float32Array,
    count: number,
    width: number,
    height: number,
  ): void {
    if (!this.active) return;
    fitView(this.camera, positions, count, width, height);
    this.motion = createCameraMotion(this.camera);
  }

  fitCoreView(
    positions: Float32Array,
    count: number,
    width: number,
    height: number,
    maxScale = 1,
  ): void {
    if (!this.active) return;
    fitCoreView(this.camera, positions, count, width, height, maxScale);
    this.motion = createCameraMotion(this.camera);
  }

  centerView(x: number, y: number, width: number, height: number): void {
    if (!this.active) return;
    centerView(this.camera, x, y, width, height);
    this.motion = createCameraMotion(this.camera);
  }

  buildArrows(
    positions: Float32Array,
    edges: Uint32Array,
    edgeCount: number,
    out: Float32Array,
    sizes?: Float32Array,
    nodeSizeMult = 1,
    reveal?: Float32Array | null,
  ): Float32Array {
    return buildArrows(
      positions,
      edges,
      edgeCount,
      this.camera.scale,
      out,
      sizes,
      nodeSizeMult,
      reveal,
    );
  }

  getCameraKeys(): CameraKeys {
    return this.keys;
  }

  applyCameraKey(
    event: { key: string; shiftKey: boolean },
    down: boolean,
  ): boolean {
    if (!this.active) return false;
    return applyCameraKey(this.keys, event, down);
  }

  clearCameraKeys(): void {
    clearCameraKeys(this.keys);
  }

  getCameraMotion(): CameraMotion {
    return this.motion;
  }

  resetCameraMotion(): void {
    if (!this.active) return;
    this.motion = createCameraMotion(this.camera);
  }

  wheelPixels(deltaMode: number, delta: number): number {
    return wheelPixels(deltaMode, delta);
  }

  nextZoomScale(deltaY: number): number {
    return Math.max(
      MIN_SCALE,
      Math.min(MAX_SCALE, nextZoomScale(this.motion.targetScale, deltaY)),
    );
  }

  sliderForce(position: number): number {
    return sliderForce(position);
  }

  centerGravity(position: number): number {
    return centerGravity(position);
  }

  linkStrength(position: number): number {
    return linkStrength(position);
  }

  repelForce(position: number): number {
    return repelForce(position);
  }

  getSpatialGrid(): SpatialGrid {
    return this.grid;
  }

  markGridDirty(
    positions: Float32Array,
    sizes?: Float32Array,
    count?: number,
  ): void {
    if (!this.active) return;
    this.grid.markDirty(positions, sizes, count);
  }

  rebuildGrid(
    positions: Float32Array,
    sizes?: Float32Array,
    count?: number,
  ): void {
    if (!this.active) return;
    this.grid.build(positions, sizes, count);
  }

  pickNode(
    wx: number,
    wy: number,
    nodeSizeMult = 1,
  ): number {
    return this.grid.pick(wx, wy, this.camera.scale, nodeSizeMult);
  }

  queryGridBounds(
    minWx: number,
    minWy: number,
    maxWx: number,
    maxWy: number,
  ): number[] {
    return this.grid.queryBounds(minWx, minWy, maxWx, maxWy);
  }

  decodeGraphSessionOpen(buffer: Uint8Array) {
    return decodeGraphSessionOpen(buffer);
  }

  decodeGraphSessionStep(buffer: Uint8Array) {
    return decodeGraphSessionStep(buffer);
  }

  noteExcerpt(markdown: string): string {
    return noteExcerpt(markdown);
  }

  labelText(path: string, isTag: boolean): string {
    return labelText(path, isTag);
  }

  labelTextAlpha(scale: number, fadeMult = 0): number {
    return labelTextAlpha(scale, fadeMult);
  }

  wrapLabel(
    measure: (text: string) => number,
    text: string,
    maxWidth: number,
  ): string[] {
    return wrapLabel(measure, text, maxWidth);
  }

  parseCssColor01(color: string): [number, number, number] | null {
    return parseCssColor01(color);
  }

  getFallbackThemeColors(): ThemeColors {
    return FALLBACK_COLORS;
  }

  readThemeColors(): ThemeColors {
    return readThemeColors();
  }

  buildColorArray(map: number[], colorContext: ColorContext): Float32Array {
    return buildColorArray(map, colorContext);
  }

  buildAlphaArray(map: number[], colorContext: ColorContext): Float32Array {
    return buildAlphaArray(map, colorContext);
  }

  createInteractions(ctx: InteractionsContext): GraphHandlers {
    return createInteractions(ctx);
  }

  registerLeaf(
    tabId: string,
    handle: GraphLeafHandle,
  ): { dispose: () => void } {
    if (!this.active) return { dispose: () => {} };
    this.leafDisposers.get(tabId)?.dispose();
    const registration = graphLeafRegistry.register(tabId, handle);
    const tracked = {
      dispose: () => {
        registration.dispose();
        if (this.leafDisposers.get(tabId) === tracked) {
          this.leafDisposers.delete(tabId);
        }
      },
    };
    this.leafDisposers.set(tabId, tracked);
    return tracked;
  }

  getLeaf(tabId: string | undefined): GraphLeafHandle | undefined {
    return graphLeafRegistry.get(tabId);
  }

  disposeLeaves(): void {
    for (const disposer of this.leafDisposers.values()) {
      disposer.dispose();
    }
    this.leafDisposers.clear();
  }

  getGraphBenchHandle(): GraphBenchHandle | null {
    return graphBenchHandle();
  }

  emitFrame(frame: GraphFrame): void {
    if (!this.active) return;
    emitGraphFrame(frame);
  }

  emitError(message: string): void {
    if (!this.active) return;
    emitGraphError(message);
  }

  nextFrame(timeoutMs = 30_000, afterSeq?: number): Promise<GraphFrame> {
    return nextGraphFrame(timeoutMs, afterSeq);
  }

  getFrameSeq(): number {
    return getGraphFrameSeq();
  }

  resetBenchState(): void {
    resetGraphBenchState();
  }

  reset(): void {
    if (!this.active) return;
    this.camera = { scale: 1, ox: 0, oy: 0 };
    this.keys = createCameraKeys();
    this.motion = createCameraMotion(this.camera);
    this.grid = new SpatialGrid(this.gridCellSize);
    this.disposeLeaves();
    resetGraphBenchState();
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.disposeLeaves();
    this.camera = { scale: 1, ox: 0, oy: 0 };
    this.keys = createCameraKeys();
    this.motion = createCameraMotion(this.camera);
    this.grid = new SpatialGrid(this.gridCellSize);
    resetGraphBenchState();
  }
}

export function createGraphRuntimeController(
  options?: GraphRuntimeOptions,
): GraphRuntimeController {
  return new GraphRuntimeController(options);
}
