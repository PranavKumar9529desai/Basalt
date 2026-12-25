import { useRef, useState } from "react";
import type { GraphRenderer } from "@workspace/graph";
import type { LeafMode } from "@workspace/utils";
import type { GraphColorGroup, GraphLayoutMode } from "../../types";
import type { HoverState, MenuState, Ref } from "../../lib/interactions";
import type { GraphProgression } from "../../lib/benchState";
import type { CameraMotion } from "../../lib/cameraMotion";
import { FALLBACK_COLORS, type ThemeColors } from "../../lib/themeColors";
import type { ViewTransform } from "../../types";
import type { GraphFrame } from "../../types";
import { SpatialGrid } from "../../lib/spatialGrid";
import { createCameraKeys, type CameraKeys } from "../../lib/cameraKeys";
import type { GraphSessionServiceLike } from "@workspace/app-api";

/** Live mirror of the leaf controls, written during render so the mount-only
 * engine reads current values without re-mounting. */
export interface GraphEngineControls {
  query: string;
  local: boolean;
  showOrphans: boolean;
  showTags: boolean;
  showFolders: boolean;
  showAttach: boolean;
  hideUnresolved?: boolean;
  showArrows?: boolean;
  overviewLandmarks?: boolean;
  labelHalo?: boolean;
  layoutMode?: GraphLayoutMode;
  repelStrength?: number;
  linkDistance?: number;
  linkStrength?: number;
  centerStrength?: number;
  activeNotePath: string | null;
  localDepth: number;
  localRoot: string | null;
  colorGroups?: GraphColorGroup[];
  localForelinks?: boolean;
  localBacklinks?: boolean;
  localInterlinks?: boolean;
  nodeSizeMult?: number;
  lineSizeMult?: number;
  textFadeMult?: number;
}

export interface GraphEngineOptions {
  openNoteRef: Ref<(path: string, mode?: LeafMode) => void>;
  setQuery: (query: string) => void;
  controls: Ref<GraphEngineControls>;
  /** Absolute vault root; scopes the persisted layout store. */
  vaultPath: string;
  /** Stable tab/leaf identifier used to own the native graph session. */
  leafId?: string;
  /** Vault-scoped native graph session service from `ViewServices`. */
  graphSessions?: GraphSessionServiceLike;
  onFileChanged?: (cb: () => void) => () => void;
  /** Fires when vault indexing settles (indexing-complete). */
  onIndexingSettled?: (cb: () => void) => () => void;
}

export interface GraphEngine {
  glRef: Ref<HTMLCanvasElement | null>;
  labelRef: Ref<HTMLCanvasElement | null>;
  wrapRef: Ref<HTMLDivElement | null>;
  pathsRef: Ref<string[]>;
  leafKindsRef: Ref<(string | null)[]>;
  isFolderRef: Ref<boolean[]>;
  viewRef: Ref<ViewTransform & { placed: boolean }>;
  hover: HoverState | null;
  preview: { excerpt: string } | null;
  menu: MenuState | null;
  loaded: boolean;
  error: string | null;
  recolor: () => void;
  refreshDisplay: () => void;
  rebuild: () => void;
  startProgression: () => void;
  startRadialProgression: () => void;
  stopProgression: () => void;
  centerOn: (full: number) => void;
  refit: () => void;
  retry: () => void;
  syncCamera: () => void;
  closeMenu: () => void;
  updateForces: (forces: {
    repelStrength: number;
    linkDistance: number;
    linkStrength: number;
    centerStrength: number;
  }) => void;
}

/**
 * Every per-instance ref and state setter the engine sub-modules share.
 * Created once per render (hooks rules); the mount-only effect and the
 * call-throughs read/write through it, so nothing closes over stale values.
 */
export interface PendingStepPatch {
  pin?: { index: number; x: number; y: number };
  unpin?: boolean;
  alphaTarget?: number;
  forces?: {
    centerStrength: number;
    repelStrength: number;
    linkStrength: number;
    linkDistance: number;
  };
  reheat?: boolean;
}

export interface OpenSessionOptions {
  reheat?: boolean;
  respawnSeed?: boolean;
  refitNarrow?: boolean;
}

export interface EngineContext {
  glRef: Ref<HTMLCanvasElement | null>;
  labelRef: Ref<HTMLCanvasElement | null>;
  wrapRef: Ref<HTMLDivElement | null>;
  rendererRef: Ref<GraphRenderer | null>;
  sessionIdRef: Ref<string>;
  leafIdRef: Ref<string>;
  graphSessionsRef: Ref<GraphSessionServiceLike | undefined>;
  settledRef: Ref<boolean>;
  landmarkScoresRef: Ref<Float32Array>;
  landmarkOrderRef: Ref<Uint32Array>;
  colorGroupIndicesRef: Ref<Uint8Array>;
  edgeFoldersRef: Ref<Float32Array>;
  edgeDuplicatesRef: Ref<Float32Array>;
  pendingStepRef: Ref<PendingStepPatch | null>;
  hoverFadeRef: Ref<number>;
  hoverPointerRef: Ref<{ x: number; y: number } | null>;
  openSessionRef: Ref<(opts?: OpenSessionOptions) => Promise<void>>;

  // Full-graph data (set once on load).
  pathsRef: Ref<string[]>;
  tagsRef: Ref<string[][]>;
  attachRef: Ref<boolean[]>;
  isTagRef: Ref<boolean[]>;
  isFolderRef: Ref<boolean[]>;
  isUnresolvedRef: Ref<boolean[]>;
  leafKindsRef: Ref<(string | null)[]>;
  edgesRef: Ref<Uint32Array>;
  edgeWeightsRef: Ref<Float32Array>;
  clusterRef: Ref<Uint32Array>;
  clusterCountRef: Ref<number>;
  themeColorsRef: Ref<ThemeColors>;
  adjRef: Ref<number[][]>;
  forwardAdjRef: Ref<number[][]>;
  backwardAdjRef: Ref<number[][]>;
  syntheticRef: Ref<boolean>;

  // Active (visible) subset, recomputed by rebuild.
  activeMapRef: Ref<number[]>;
  activeEdgesRef: Ref<Uint32Array>;
  activeAdjRef: Ref<number[][]>;
  activeEdgeAdjRef: Ref<number[][]>;
  spatialGridRef: Ref<SpatialGrid>;

  frameRef: Ref<GraphFrame | null>;
  viewRef: Ref<ViewTransform & { placed: boolean }>;
  cameraMotionRef: Ref<CameraMotion | null>;
  dragRef: Ref<{ index: number; moved: boolean } | null>;
  panRef: Ref<{ x: number; y: number } | null>;
  downRef: Ref<{ x: number; y: number } | null>;
  hoverRef: Ref<number>;
  rebuildRef: Ref<() => void>;
  recolorRef: Ref<() => void>;
  centerOnRef: Ref<(full: number) => void>;
  fitRef: Ref<() => void>;
  syncCameraRef: Ref<() => void>;
  flagsRef: Ref<Float32Array>;
  flagsDirtyRef: Ref<boolean>;
  edgeFlagsRef: Ref<Float32Array>;
  edgeFlagsDirtyRef: Ref<boolean>;
  hoverEdgeFullRef: Ref<number>;
  sizesRef: Ref<Float32Array>;
  scaleInputsRef: Ref<Float32Array>;
  /** Per-full-node timelapse reveal alpha (0 hidden … 1 visible); null = no reveal. */
  timelapseRevealRef: Ref<Float32Array | null>;
  /** Live timelapse counters for the agent probe. */
  timelapseProgressRef: Ref<GraphProgression | null>;
  /** Base node alphas for the current active map (theme/filter driven). */
  nodeAlphaBaseRef: Ref<Float32Array>;
  /** Reused node alpha output while the timelapse runs. */
  nodeAlphaScratchRef: Ref<Float32Array>;
  /** Reused per-edge reveal output while the timelapse runs. */
  edgeRevealScratchRef: Ref<Float32Array>;
  /** Per-node timelapse reveal time (Unix seconds). */
  revealRef: Ref<Float64Array>;
  timelapseTimerRef: Ref<number | null>;
  arrowOutRef: Ref<Float32Array>;
  lastArrowFrameRef: Ref<GraphFrame | null>;
  lastArrowScaleRef: Ref<number>;
  /** Called once each time the sim reaches `settled` with its positions.
   *  The draw loop reports; layout persistence subscribes (see `rebuild.ts`). */
  onSettledRef: Ref<((positions: Float32Array) => void) | null>;
  /** Invalidate the cached layout keys after an in-place force change. */
  markLayoutDirtyRef: Ref<() => void>;
  /** performance.now() of the last camera gesture (wheel or held key) — the
   *  shared "gesture in flight" clock that makes physics yield to the input. */
  lastWheelRef: Ref<number>;
  /** Held pan/zoom keys; the camera integrator consumes them per frame. */
  keysRef: Ref<CameraKeys>;
  /** Released-pan inertia in CSS px/ms (zero when the camera is at rest). */
  panVelocityRef: Ref<{ x: number; y: number }>;
  dirtyRef: Ref<boolean>;
  /** Leaf visibility (ADR-0140 decision 31): false while the leaf is hidden
   *  or the document is hidden — sim pump, worker ticks, and repaint all gate
   *  on it, and vault refreshes defer to the next visible transition. */
  visibleRef: Ref<boolean>;
  /** Explicit host/ViewHost visibility override (`onShow`/`onHide`). */
  leafVisibleRef?: Ref<boolean>;
  /** Subscribers notified on every visibility transition (draw loop, loader). */
  visibilityListenersRef: Ref<Set<(visible: boolean) => void>>;
  excerptCacheRef: Ref<Map<string, string>>;
  hoverFetchRef: Ref<number>;
  hoverFullRef: Ref<number>;

  // Render-phase values from the options (opts is re-created each render;
  // effects read the refs instead of closing over it).
  openNoteRef: Ref<(path: string, mode?: LeafMode) => void>;
  /** Optional native endpoint override for hover excerpt fetches. */
  openFileRef?: Ref<((path: string) => Promise<string>) | undefined>;
  setQuery: (query: string) => void;
  controls: Ref<GraphEngineControls>;
  vaultPathRef: Ref<string>;
  reloadNonce: number;
  setReloadNonce: (fn: (v: number) => number) => void;

  // React state setters.
  setLoaded: (v: boolean) => void;
  setError: (e: string | null) => void;
  setHover: (h: HoverState | null) => void;
  setPreview: (p: { excerpt: string } | null) => void;
  setMenu: (m: MenuState | null) => void;

  // React state values (returned from the hook to the leaf).
  loaded: boolean;
  error: string | null;
  hover: HoverState | null;
  preview: { excerpt: string } | null;
  menu: MenuState | null;
  onFileChanged?: (cb: () => void) => () => void;
  onIndexingSettled?: (cb: () => void) => () => void;
}

export function createEngineContext(opts: GraphEngineOptions): EngineContext {
  const glRef = useRef<HTMLCanvasElement | null>(null);
  const vaultPathRef = useRef(opts.vaultPath);
  vaultPathRef.current = opts.vaultPath;
  const labelRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<GraphRenderer | null>(null);
  const leafIdRef = useRef(opts.leafId ?? "graph-leaf");
  leafIdRef.current = opts.leafId ?? "graph-leaf";
  const graphSessionsRef = useRef<GraphSessionServiceLike | undefined>(
    opts.graphSessions,
  );
  graphSessionsRef.current = opts.graphSessions;
  const sessionIdRef = useRef<string>("");
  const settledRef = useRef(false);
  const landmarkScoresRef = useRef<Float32Array>(new Float32Array(0));
  const landmarkOrderRef = useRef<Uint32Array>(new Uint32Array(0));
  const colorGroupIndicesRef = useRef<Uint8Array>(new Uint8Array(0));
  const edgeFoldersRef = useRef<Float32Array>(new Float32Array(0));
  const edgeDuplicatesRef = useRef<Float32Array>(new Float32Array(0));
  const pendingStepRef = useRef<PendingStepPatch | null>(null);
  const hoverFadeRef = useRef(0);
  const hoverPointerRef = useRef<{ x: number; y: number } | null>(null);
  const openSessionRef = useRef<(opts?: OpenSessionOptions) => Promise<void>>(
    async () => {},
  );

  // Full-graph data (set once on load).
  const pathsRef = useRef<string[]>([]);
  const tagsRef = useRef<string[][]>([]);
  const attachRef = useRef<boolean[]>([]);
  const isTagRef = useRef<boolean[]>([]);
  const isFolderRef = useRef<boolean[]>([]);
  const isUnresolvedRef = useRef<boolean[]>([]);
  const leafKindsRef = useRef<(string | null)[]>([]);
  const edgesRef = useRef<Uint32Array>(new Uint32Array(0));
  const edgeWeightsRef = useRef<Float32Array>(new Float32Array(0));
  const clusterRef = useRef<Uint32Array>(new Uint32Array(0));
  const clusterCountRef = useRef(1);
  const themeColorsRef = useRef<ThemeColors>(FALLBACK_COLORS);
  const adjRef = useRef<number[][]>([]);
  const forwardAdjRef = useRef<number[][]>([]);
  const backwardAdjRef = useRef<number[][]>([]);
  const syntheticRef = useRef(false);

  // Active (visible) subset, recomputed by `rebuild`.
  const activeMapRef = useRef<number[]>([]);
  const activeEdgesRef = useRef<Uint32Array>(new Uint32Array(0));
  const activeAdjRef = useRef<number[][]>([]);
  const activeEdgeAdjRef = useRef<number[][]>([]);
  const spatialGridRef = useRef<SpatialGrid>(new SpatialGrid());

  const frameRef = useRef<GraphFrame | null>(null);
  const cameraMotionRef = useRef<CameraMotion | null>(null);
  const viewRef = useRef<ViewTransform & { placed: boolean }>({
    scale: 1,
    ox: 0,
    oy: 0,
    placed: false,
  });
  const dragRef = useRef<{ index: number; moved: boolean } | null>(null);
  const panRef = useRef<{ x: number; y: number } | null>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const hoverRef = useRef(-1);
  const rebuildRef = useRef<() => void>(() => {});
  const recolorRef = useRef<() => void>(() => {});
  const centerOnRef = useRef<(full: number) => void>(() => {});
  const fitRef = useRef<() => void>(() => {});
  const syncCameraRef = useRef<() => void>(() => {});
  // Per-subset hover flag buffer for the renderer (uploaded when dirty).
  const flagsRef = useRef<Float32Array>(new Float32Array(0));
  const flagsDirtyRef = useRef(false);
  const edgeFlagsRef = useRef<Float32Array>(new Float32Array(0));
  const edgeFlagsDirtyRef = useRef(false);
  const hoverEdgeFullRef = useRef(-1);
  // Per-subset drawn sizes (CSS px diameter) and the underlying importance
  // array (link degree / tag note-count) they are derived from.
  const sizesRef = useRef<Float32Array>(new Float32Array(0));
  const scaleInputsRef = useRef<Float32Array>(new Float32Array(0));
  const revealRef = useRef<Float64Array>(new Float64Array(0));
  const timelapseRevealRef = useRef<Float32Array | null>(null);
  const timelapseProgressRef = useRef<GraphProgression | null>(null);
  const nodeAlphaBaseRef = useRef<Float32Array>(new Float32Array(0));
  const nodeAlphaScratchRef = useRef<Float32Array>(new Float32Array(0));
  const edgeRevealScratchRef = useRef<Float32Array>(new Float32Array(0));
  const timelapseTimerRef = useRef<number | null>(null);
  const arrowOutRef = useRef(new Float32Array(0));
  const lastWheelRef = useRef(Number.NEGATIVE_INFINITY);
  const keysRef = useRef<CameraKeys>(createCameraKeys());
  const panVelocityRef = useRef({ x: 0, y: 0 });
  const lastArrowFrameRef = useRef<GraphFrame | null>(null);
  const lastArrowScaleRef = useRef(1);
  const onSettledRef = useRef<((positions: Float32Array) => void) | null>(null);
  const markLayoutDirtyRef = useRef<() => void>(() => {});
  const dirtyRef = useRef(true);
  const visibleRef = useRef(true);
  const visibilityListenersRef = useRef<Set<(visible: boolean) => void>>(new Set());
  const excerptCacheRef = useRef<Map<string, string>>(new Map());
  const hoverFetchRef = useRef(0);
  const hoverFullRef = useRef(-1);

  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [preview, setPreview] = useState<{ excerpt: string } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);

  return {
    glRef,
    labelRef,
    wrapRef,
    rendererRef,
    sessionIdRef,
    leafIdRef,
    graphSessionsRef,
    settledRef,
    landmarkScoresRef,
    landmarkOrderRef,
    colorGroupIndicesRef,
    edgeFoldersRef,
    edgeDuplicatesRef,
    pendingStepRef,
    hoverFadeRef,
    hoverPointerRef,
    openSessionRef,
    pathsRef,
    tagsRef,
    attachRef,
    isTagRef,
    isFolderRef,
    leafKindsRef,
    edgesRef,
    edgeWeightsRef,
    clusterRef,
    clusterCountRef,
    themeColorsRef,
    adjRef,
    forwardAdjRef,
    backwardAdjRef,
    syntheticRef,
    activeMapRef,
    activeEdgesRef,
    activeAdjRef,
    activeEdgeAdjRef,
    spatialGridRef,
    frameRef,
    viewRef,
    cameraMotionRef,
    dragRef,
    panRef,
    downRef,
    hoverRef,
    rebuildRef,
    recolorRef,
    centerOnRef,
    fitRef,
    syncCameraRef,
    flagsRef,
    flagsDirtyRef,
    isUnresolvedRef,
    edgeFlagsRef,
    edgeFlagsDirtyRef,
    hoverEdgeFullRef,
    sizesRef,
    scaleInputsRef,
    revealRef,
    timelapseRevealRef,
    timelapseProgressRef,
    nodeAlphaBaseRef,
    nodeAlphaScratchRef,
    edgeRevealScratchRef,
    timelapseTimerRef,
    arrowOutRef,
    lastArrowFrameRef,
    lastWheelRef,
    keysRef,
    panVelocityRef,
    lastArrowScaleRef,
    onSettledRef,
    markLayoutDirtyRef,
    dirtyRef,
    visibleRef,
    visibilityListenersRef,
    excerptCacheRef,
    hoverFetchRef,
    hoverFullRef,
    openNoteRef: opts.openNoteRef,
    setQuery: opts.setQuery,
    vaultPathRef,
    onFileChanged: opts.onFileChanged,
    onIndexingSettled: opts.onIndexingSettled,
    controls: opts.controls,
    setLoaded,
    setError,
    setHover,
    setPreview,
    setMenu,
    reloadNonce,
    setReloadNonce,
    loaded,
    error,
    hover,
    preview,
    menu,
  };
}
