/**
 * Graph feature domain types (ADR-014 / ADR-014). Shared vocabulary for the
 * full-graph data model, the wasm force-sim frames, and the persisted view
 * state. Module-local helper types stay in their modules; the public leaf
 * component `Graph` remains in the feature barrel.
 */

/** Graph layout algorithm mode. */
export type GraphLayoutMode = "auto" | "classic" | "map";

/** Grouping lens used by the graph map. */
export type GraphMapLens = "folders" | "tags" | "communities";

/** Effective mode resolved by the graph session for the current scene. */
export type GraphMapEffectiveMode = "classic" | "map";

/** Overview area metadata carried by the Map wire trailer. */
export interface GraphMapArea {
  key: string;
  label: string;
  memberCount: number;
  provenance: number;
  topTags: string[];
}

/** Live Map overview scene state kept by the graph engine. */
export interface GraphMapScene {
  effectiveMode: "map";
  lens: GraphMapLens;
  visibleNotes: number;
  areas: GraphMapArea[];
  edgeWeights: Uint32Array;
  edges: Uint32Array;
}

/** Priority query-based color rule for custom node coloring. */
export interface GraphColorGroup {
  id: string;
  query: string;
  color: string;
}

/** Camera/viewBox of the graph canvas (engine keeps it in `viewRef`). */
export interface ViewTransform {
  scale: number;
  ox: number;
  oy: number;
}

/** Camera transform with optional "placed" status for persistence gating. */
export interface PersistableCamera extends ViewTransform {
  placed?: boolean;
}

/** Node metadata from the Rust graph snapshot. */
export interface GraphNodeMeta {
  path: string;
  tags: string[];
  is_attachment: boolean;
  is_tag: boolean;
  is_folder: boolean;
  is_unresolved?: boolean;
  cluster: number;
  /** Indexed leaf kind, snake_case from Rust (ADR-044). */
  leaf_kind?: string | null;
}

/** Full-graph snapshot produced by Rust `encode_graph_snapshot_binary`. */
export interface GraphSnapshot {
  node_count: number;
  nodes: GraphNodeMeta[];
  /** Unix seconds used to order the timelapse; `0` for synthesized nodes. */
  times?: number[] | Uint32Array;
  edges: number[] | Uint32Array;
  edge_weights: number[] | Float32Array;
  precomputedData?: GraphData;
}
/** One wasm force-sim frame posted back to the main thread. */
export interface GraphFrame {
  positions: Float32Array;
  nodeCount: number;
  alpha: number;
}

/** The full-graph arrays the engine derives once from a `get_graph`
 * snapshot (see `snapshotToGraphData`). All fixed-size typed arrays; used by
 * filters/localGraph (read-only) and the rebuild path. */
export interface GraphData {
  paths: string[];
  tags: string[][];
  attach: boolean[];
  isTag: boolean[];
  isFolder: boolean[];
  isUnresolved: boolean[];
  /** Indexed leaf kind per node (`null` = unclassified, resolve at open). */
  leafKinds: (string | null)[];
  edges: Uint32Array;
  edgeWeights: Float32Array;
  cluster: Uint32Array;
  clusterCount: number;
  adj: number[][];
  forwardAdj?: number[][];
  backwardAdj?: number[][];
  scaleInputs: Float32Array;
  /** Per-node timelapse reveal time in Unix seconds; `Infinity` = no file time. */
  reveal: Float64Array;
}

/** Persisted graph view state (workspace store under `graphState:<tab>`). */
export interface PersistedGraphState {
  query: string;
  local: boolean;
  localDepth: number;
  localRoot: string | null;
  localForelinks?: boolean;
  localBacklinks?: boolean;
  localInterlinks?: boolean;
  showOrphans: boolean;
  showTags?: boolean;
  showFolders: boolean;
  showAttach: boolean;
  hideUnresolved?: boolean;
  showArrows?: boolean;
  overviewLandmarks?: boolean;
  labelHalo?: boolean;
  layoutMode?: GraphLayoutMode;
  colorGroups?: GraphColorGroup[];
  nodeSizeMult?: number;
  lineSizeMult?: number;
  textFadeMult?: number;
  repelStrength?: number;
  linkDistance?: number;
  linkStrength?: number;
  centerStrength?: number;
  controlsOpen: boolean;
  camera?: { scale: number; ox: number; oy: number };
}

/** The subset of `PersistedGraphState` fed by the controls (no camera). */
export interface PersistenceValues {
  query: string;
  local: boolean;
  localDepth: number;
  localRoot: string | null;
  localForelinks?: boolean;
  localBacklinks?: boolean;
  localInterlinks?: boolean;
  showOrphans: boolean;
  showTags?: boolean;
  showFolders: boolean;
  showAttach: boolean;
  hideUnresolved?: boolean;
  showArrows?: boolean;
  overviewLandmarks?: boolean;
  labelHalo?: boolean;
  layoutMode?: GraphLayoutMode;
  colorGroups?: GraphColorGroup[];
  nodeSizeMult?: number;
  lineSizeMult?: number;
  textFadeMult?: number;
  repelStrength?: number;
  linkDistance?: number;
  linkStrength?: number;
  centerStrength?: number;
  controlsOpen: boolean;
}

/** Per-node label easing state (Obsidian's `fadeAlpha` + `moveText`). */
export interface LabelMotion {
  fade: number;
  move: number;
}
