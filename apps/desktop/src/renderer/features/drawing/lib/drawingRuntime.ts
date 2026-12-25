import {
  getActiveDrawing,
  setActiveDrawing,
} from "./activeDrawing";
import {
  createDarkCanvasColorMapper,
  createDarkCanvasMappingState,
  type DarkCanvasColorMapper,
  type DarkCanvasMappingState,
} from "./darkCanvasColorMath";
import {
  CANVAS_BG,
  darkModePreInvert,
  getSurfaceColor,
  isSceneDirty,
  makeEmptySceneJson,
  type SceneSnapshot,
} from "./scene";

type ActiveDrawing = Parameters<typeof setActiveDrawing>[0];

export interface DrawingRuntimeOptions {
  snapshot?: SceneSnapshot | null;
  darkMappingActive?: boolean;
}

export interface DrawingRuntimeSnapshot {
  readonly sceneSnapshot: SceneSnapshot | null;
  readonly active: boolean;
}

/**
 * Vault-scoped pure drawing controller: scene dirty detection, dark-canvas
 * color math/gating, and the active imperative drawing latch. Excalidraw
 * itself, React wrappers, and export UI stay behind the lazy `index.ts` entry.
 */
export class DrawingRuntimeController {
  private readonly colorMapper: DarkCanvasColorMapper =
    createDarkCanvasColorMapper();
  private readonly mappingState: DarkCanvasMappingState =
    createDarkCanvasMappingState();
  private sceneSnapshot: SceneSnapshot | null;
  private disposed = false;

  constructor(options: DrawingRuntimeOptions = {}) {
    this.sceneSnapshot = options.snapshot ?? null;
    if (options.darkMappingActive) this.mappingState.setActive(true);
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getSnapshot(): DrawingRuntimeSnapshot {
    return {
      sceneSnapshot: this.sceneSnapshot,
      active: this.mappingState.isActive(),
    };
  }

  readonly canvasBackground = CANVAS_BG;

  mapColorForDarkCanvas(value: unknown): string | null {
    return this.colorMapper.mapColor(value);
  }

  clearColorCache(): void {
    this.colorMapper.clearCache();
  }

  colorCacheSize(): number {
    return this.colorMapper.cacheSize();
  }

  setDarkCanvasMapping(active: boolean): void {
    if (!this.active) return;
    this.mappingState.setActive(active);
  }

  isDarkCanvasMappingActive(): boolean {
    return this.mappingState.isActive();
  }

  withDarkCanvasMappingSuspended<T>(run: () => T): T {
    if (!this.active) return run();
    return this.mappingState.withSuspended(run);
  }

  mappingDecision(detached: boolean, containerDark: boolean): boolean {
    return this.mappingState.decision(detached, containerDark);
  }

  makeEmptySceneJson(): string {
    return makeEmptySceneJson();
  }

  isSceneDirty(prev: SceneSnapshot, next: SceneSnapshot): boolean {
    return isSceneDirty(prev, next);
  }

  getSceneSnapshot(): SceneSnapshot | null {
    return this.sceneSnapshot;
  }

  /** Replace the tracked scene snapshot and report whether it is a dirty edit. */
  observeScene(next: SceneSnapshot): boolean {
    if (!this.active) return false;
    const previous = this.sceneSnapshot;
    this.sceneSnapshot = next;
    if (!previous) return true;
    return isSceneDirty(previous, next);
  }

  getSurfaceColor(): string {
    return getSurfaceColor();
  }

  darkModePreInvert(hex: string): string {
    return darkModePreInvert(hex);
  }

  getActiveDrawing(): ActiveDrawing {
    return this.active ? getActiveDrawing() : null;
  }

  setActiveDrawing(api: ActiveDrawing): void {
    if (!this.active) return;
    setActiveDrawing(api);
  }

  reset(): void {
    if (!this.active) return;
    this.sceneSnapshot = null;
    this.colorMapper.clearCache();
    this.mappingState.reset();
    setActiveDrawing(null);
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.sceneSnapshot = null;
    this.colorMapper.clearCache();
    this.mappingState.reset();
    setActiveDrawing(null);
  }
}

export function createDrawingRuntimeController(
  options?: DrawingRuntimeOptions,
): DrawingRuntimeController {
  return new DrawingRuntimeController(options);
}
