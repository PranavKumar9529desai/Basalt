/**
 * Pure imperative graph engine controller (ADR-0148, ADR-0151).
 * Composes the shared engine sub-modules over one `EngineContext` without
 * React or Zustand.
 */
import type { GraphSessionServiceLike } from "@workspace/app-api";
import type { GraphRenderer } from "@workspace/graph";
import { signal, type LeafMode, type ReadonlySignal } from "@workspace/utils/pure";
import {
  graphBenchHandle,
  registerGraphBenchHandle,
  type GraphBenchHandle,
  type GraphProgression,
} from "../../lib/benchState";
import { createCameraKeys, type CameraKeys } from "../../lib/cameraKeys";
import type { CameraMotion } from "../../lib/cameraMotion";
import { toWorld } from "../../lib/geometry";
import type { HoverState, MenuState, Ref } from "../../lib/interactions";
import { SpatialGrid } from "../../lib/spatialGrid";
import { FALLBACK_COLORS, type ThemeColors } from "../../lib/themeColors";
import type { GraphFrame, ViewTransform } from "../../types";
import { sampleGraphNodes } from "./benchSample";
import { bindInteractions, type Interactions } from "./bindEvents";
import { initCamera } from "./camera";
import type {
  EngineContext,
  GraphEngineControls,
  OpenSessionOptions,
  PendingStepPatch,
} from "./context";
import { startDrawLoop, type DrawLoop } from "./draw";
import { initLoader, type Loader } from "./loader";
import { initRebuild } from "./rebuild";
import { initScene, type Scene } from "./scene";
import { attachThemeObserver, setRecolor } from "./theme";
import { startTimelapse, stopTimelapse } from "./timelapse";
import { attachLeafVisibility, type LeafVisibility } from "./visibility";

export interface NativeGraphEngineOptions {
  readonly glCanvas: HTMLCanvasElement;
  readonly labelCanvas: HTMLCanvasElement;
  readonly wrapEl: HTMLDivElement;
  readonly controls: Ref<GraphEngineControls>;
  readonly openNoteRef: Ref<(path: string, mode?: LeafMode) => void>;
  readonly setQuery: (query: string) => void;
  readonly openFile?: (path: string) => Promise<string>;
  readonly vaultPath: string;
  readonly leafId: string;
  readonly graphSessions?: GraphSessionServiceLike;
  readonly initialVisible?: boolean;
  readonly onFileChanged?: (cb: () => void) => () => void;
  readonly onIndexingSettled?: (cb: () => void) => () => void;
}

export interface GraphEngineForces {
  repelStrength: number;
  linkDistance: number;
  linkStrength: number;
  centerStrength: number;
}

export interface GraphEngineController {
  readonly loaded: ReadonlySignal<boolean>;
  readonly error: ReadonlySignal<string | null>;
  readonly hover: ReadonlySignal<HoverState | null>;
  readonly preview: ReadonlySignal<{ excerpt: string } | null>;
  readonly menu: ReadonlySignal<MenuState | null>;
  readonly pathsRef: Ref<string[]>;
  readonly isFolderRef: Ref<boolean[]>;
  readonly viewRef: Ref<ViewTransform & { placed: boolean }>;
  start(): boolean;
  retry(): boolean;
  setVisible(visible: boolean): void;
  recolor(): void;
  refreshDisplay(): void;
  rebuild(): void;
  startProgression(): void;
  startRadialProgression(): void;
  stopProgression(): void;
  centerOn(full: number): void;
  refit(): void;
  syncCamera(): void;
  closeMenu(): void;
  updateForces(forces: GraphEngineForces): void;
  dispose(): void;
}

function makeRef<T>(current: T): Ref<T> {
  return { current };
}

interface MountedRun {
  scene: Scene;
  visibility: LeafVisibility;
  themeObserver: { destroy: () => void };
  loader: Loader;
  interactions: Interactions;
  draw: DrawLoop;
  benchHandle: GraphBenchHandle;
}

export function createGraphEngine(
  options: NativeGraphEngineOptions,
): GraphEngineController {
  const loadedSig = signal(false);
  const errorSig = signal<string | null>(null);
  const hoverSig = signal<HoverState | null>(null);
  const previewSig = signal<{ excerpt: string } | null>(null);
  const menuSig = signal<MenuState | null>(null);

  const initialVisible = options.initialVisible ?? true;
  const openFileRef = makeRef<((path: string) => Promise<string>) | undefined>(
    options.openFile,
  );
  const leafVisibleRef = makeRef(initialVisible);

  const ctx: EngineContext = {
    glRef: makeRef<HTMLCanvasElement | null>(options.glCanvas),
    labelRef: makeRef<HTMLCanvasElement | null>(options.labelCanvas),
    wrapRef: makeRef<HTMLDivElement | null>(options.wrapEl),
    rendererRef: makeRef<GraphRenderer | null>(null),
    sessionIdRef: makeRef(""),
    leafIdRef: makeRef(options.leafId),
    graphSessionsRef: makeRef<GraphSessionServiceLike | undefined>(
      options.graphSessions,
    ),
    settledRef: makeRef(false),
    landmarkScoresRef: makeRef(new Float32Array(0)),
    landmarkOrderRef: makeRef(new Uint32Array(0)),
    colorGroupIndicesRef: makeRef(new Uint8Array(0)),
    edgeFoldersRef: makeRef(new Float32Array(0)),
    edgeDuplicatesRef: makeRef(new Float32Array(0)),
    pendingStepRef: makeRef<PendingStepPatch | null>(null),
    hoverFadeRef: makeRef(0),
    hoverPointerRef: makeRef<{ x: number; y: number } | null>(null),
    openSessionRef: makeRef<(opts?: OpenSessionOptions) => Promise<void>>(
      async () => {},
    ),
    pathsRef: makeRef<string[]>([]),
    tagsRef: makeRef<string[][]>([]),
    attachRef: makeRef<boolean[]>([]),
    isTagRef: makeRef<boolean[]>([]),
    isFolderRef: makeRef<boolean[]>([]),
    isUnresolvedRef: makeRef<boolean[]>([]),
    leafKindsRef: makeRef<(string | null)[]>([]),
    edgesRef: makeRef(new Uint32Array(0)),
    edgeWeightsRef: makeRef(new Float32Array(0)),
    clusterRef: makeRef(new Uint32Array(0)),
    clusterCountRef: makeRef(1),
    themeColorsRef: makeRef<ThemeColors>(FALLBACK_COLORS),
    adjRef: makeRef<number[][]>([]),
    forwardAdjRef: makeRef<number[][]>([]),
    backwardAdjRef: makeRef<number[][]>([]),
    syntheticRef: makeRef(false),
    activeMapRef: makeRef<number[]>([]),
    activeEdgesRef: makeRef(new Uint32Array(0)),
    activeAdjRef: makeRef<number[][]>([]),
    activeEdgeAdjRef: makeRef<number[][]>([]),
    spatialGridRef: makeRef(new SpatialGrid()),
    frameRef: makeRef<GraphFrame | null>(null),
    viewRef: makeRef<ViewTransform & { placed: boolean }>({
      scale: 1,
      ox: 0,
      oy: 0,
      placed: false,
    }),
    cameraMotionRef: makeRef<CameraMotion | null>(null),
    dragRef: makeRef<{ index: number; moved: boolean } | null>(null),
    panRef: makeRef<{ x: number; y: number } | null>(null),
    downRef: makeRef<{ x: number; y: number } | null>(null),
    hoverRef: makeRef(-1),
    rebuildRef: makeRef<() => void>(() => {}),
    recolorRef: makeRef<() => void>(() => {}),
    centerOnRef: makeRef<(full: number) => void>(() => {}),
    fitRef: makeRef<() => void>(() => {}),
    syncCameraRef: makeRef<() => void>(() => {}),
    flagsRef: makeRef(new Float32Array(0)),
    flagsDirtyRef: makeRef(false),
    edgeFlagsRef: makeRef(new Float32Array(0)),
    edgeFlagsDirtyRef: makeRef(false),
    hoverEdgeFullRef: makeRef(-1),
    sizesRef: makeRef(new Float32Array(0)),
    scaleInputsRef: makeRef(new Float32Array(0)),
    timelapseRevealRef: makeRef<Float32Array | null>(null),
    timelapseProgressRef: makeRef<GraphProgression | null>(null),
    nodeAlphaBaseRef: makeRef(new Float32Array(0)),
    nodeAlphaScratchRef: makeRef(new Float32Array(0)),
    edgeRevealScratchRef: makeRef(new Float32Array(0)),
    revealRef: makeRef(new Float64Array(0)),
    timelapseTimerRef: makeRef<number | null>(null),
    arrowOutRef: makeRef(new Float32Array(0)),
    lastArrowFrameRef: makeRef<GraphFrame | null>(null),
    lastArrowScaleRef: makeRef(1),
    onSettledRef: makeRef<((positions: Float32Array) => void) | null>(null),
    markLayoutDirtyRef: makeRef<() => void>(() => {}),
    lastWheelRef: makeRef(Number.NEGATIVE_INFINITY),
    keysRef: makeRef<CameraKeys>(createCameraKeys()),
    panVelocityRef: makeRef({ x: 0, y: 0 }),
    dirtyRef: makeRef(true),
    visibleRef: makeRef(initialVisible),
    leafVisibleRef,
    visibilityListenersRef: makeRef(new Set<(visible: boolean) => void>()),
    excerptCacheRef: makeRef(new Map<string, string>()),
    hoverFetchRef: makeRef(0),
    hoverFullRef: makeRef(-1),
    openNoteRef: options.openNoteRef,
    openFileRef,
    setQuery: options.setQuery,
    controls: options.controls,
    vaultPathRef: makeRef(options.vaultPath),
    reloadNonce: 0,
    setReloadNonce: () => {},
    setLoaded: (value) => loadedSig.set(value),
    setError: (err) => errorSig.set(err),
    setHover: (hover) => hoverSig.set(hover),
    setPreview: (preview) => previewSig.set(preview),
    setMenu: (menu) => menuSig.set(menu),
    loaded: false,
    error: null,
    hover: null,
    preview: null,
    menu: null,
    onFileChanged: options.onFileChanged,
    onIndexingSettled: options.onIndexingSettled,
  };

  ctx.recolorRef.current = () => setRecolor(ctx);

  let run: MountedRun | null = null;
  let disposed = false;

  const teardownRun = (): void => {
    if (!run) return;
    const current = run;
    run = null;
    stopTimelapse(ctx);
    if (graphBenchHandle() === current.benchHandle) {
      registerGraphBenchHandle(null);
    }
    current.visibility.destroy();
    current.themeObserver.destroy();
    current.scene.destroy();
    current.draw.destroy();
    current.loader.destroy();
    current.interactions.destroy();
    ctx.rendererRef.current?.dispose();
    ctx.rendererRef.current = null;
  };

  const mountRun = (): boolean => {
    if (disposed) return false;
    teardownRun();
    const scene = initScene(ctx);
    if (!scene) return false;
    const visibility = attachLeafVisibility(ctx);
    const themeObserver = attachThemeObserver(ctx);
    initRebuild(ctx);
    initCamera(ctx);
    const loader = initLoader(ctx);
    const benchHandle: GraphBenchHandle = {
      canvas: options.glCanvas,
      view: () => ctx.viewRef.current,
      frame: () => ctx.frameRef.current,
      sample: (paths, count, revealedOnly) =>
        sampleGraphNodes(ctx, paths, count, revealedOnly),
      renderStats: () => ctx.rendererRef.current?.getLastRenderStats() ?? null,
      progression: () => ctx.timelapseProgressRef.current,
      gpuTimings: () => ctx.rendererRef.current?.getGpuTimings() ?? null,
      pickNode: (sx, sy) => {
        const grid = ctx.spatialGridRef.current;
        if (!grid || grid.count === 0) return -1;
        const [wx, wy] = toWorld(sx, sy, ctx.viewRef.current);
        return grid.pick(
          wx,
          wy,
          ctx.viewRef.current.scale,
          ctx.controls.current.nodeSizeMult ?? 1,
        );
      },
      refit: () => {
        ctx.fitRef.current();
        ctx.dirtyRef.current = true;
      },
      isSettled: (target = 0.03) =>
        ctx.settledRef.current || (ctx.frameRef.current?.alpha ?? 1) <= target,
    };
    registerGraphBenchHandle(benchHandle);
    const interactions = bindInteractions(ctx);
    const draw = startDrawLoop(ctx);
    run = {
      scene,
      visibility,
      themeObserver,
      loader,
      interactions,
      draw,
      benchHandle,
    };
    return true;
  };

  return {
    loaded: loadedSig,
    error: errorSig,
    hover: hoverSig,
    preview: previewSig,
    menu: menuSig,
    pathsRef: ctx.pathsRef,
    isFolderRef: ctx.isFolderRef,
    viewRef: ctx.viewRef,
    start: mountRun,
    retry: () => {
      errorSig.set(null);
      loadedSig.set(false);
      return mountRun();
    },
    setVisible: (visible) => {
      leafVisibleRef.current = visible;
      if (run) {
        run.visibility.sync();
      } else {
        ctx.visibleRef.current = visible;
      }
    },
    recolor: () => ctx.recolorRef.current?.(),
    refreshDisplay: () => {
      const renderer = ctx.rendererRef.current;
      if (!renderer) return;
      renderer.setNodeSizeMult(ctx.controls.current.nodeSizeMult ?? 1);
      renderer.setLineSizeMult(ctx.controls.current.lineSizeMult ?? 1);
      ctx.dirtyRef.current = true;
    },
    rebuild: () => ctx.rebuildRef.current?.(),
    startProgression: () => startTimelapse(ctx),
    startRadialProgression: () => startTimelapse(ctx, "radial"),
    stopProgression: () => {
      stopTimelapse(ctx);
      ctx.rebuildRef.current?.();
    },
    centerOn: (full) => ctx.centerOnRef.current?.(full),
    refit: () => {
      ctx.fitRef.current?.();
      ctx.dirtyRef.current = true;
    },
    syncCamera: () => ctx.syncCameraRef.current?.(),
    closeMenu: () => menuSig.set(null),
    updateForces: (forces) => {
      ctx.pendingStepRef.current = {
        ...ctx.pendingStepRef.current,
        forces,
      };
      ctx.dirtyRef.current = true;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      teardownRun();
      ctx.visibilityListenersRef.current.clear();
    },
  };
}
