import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { GraphColorGroup, GraphLayoutMode } from "../types";

export interface GraphControlsData {
  query: string;
  local: boolean;
  showOrphans: boolean;
  showTags: boolean;
  showFolders: boolean;
  showAttach: boolean;
  hideUnresolved: boolean;
  showArrows: boolean;
  overviewLandmarks: boolean;
  labelHalo: boolean;
  layoutMode: GraphLayoutMode;
  repelStrength: number;
  linkDistance: number;
  linkStrength: number;
  centerStrength: number;
  localDepth: number;
  localRoot: string | null;
  controlsOpen: boolean;
  colorGroups: GraphColorGroup[];
  localForelinks: boolean;
  localBacklinks: boolean;
  localInterlinks: boolean;
  nodeSizeMult: number;
  lineSizeMult: number;
  textFadeMult: number;
}

export type GraphLeafViewState = GraphControlsData & {
  type: "graph";
  camera?: { scale: number; ox: number; oy: number };
};

export type GraphControlsListener = (
  state: GraphControlsData,
  prev: GraphControlsData,
) => void;

export interface GraphLeafStateController {
  readonly signal: ReadonlySignal<GraphControlsData>;
  getState(): GraphControlsData;
  subscribe(listener: GraphControlsListener): () => void;
  setQuery(query: string): void;
  setLocal(local: boolean): void;
  setShowOrphans(showOrphans: boolean): void;
  setShowTags(showTags: boolean): void;
  setShowFolders(showFolders: boolean): void;
  setShowAttach(showAttach: boolean): void;
  setHideUnresolved(hideUnresolved: boolean): void;
  setShowArrows(showArrows: boolean): void;
  setOverviewLandmarks(overviewLandmarks: boolean): void;
  setLabelHalo(labelHalo: boolean): void;
  setLayoutMode(layoutMode: GraphLayoutMode): void;
  setRepelStrength(repelStrength: number): void;
  setLinkDistance(linkDistance: number): void;
  setLinkStrength(linkStrength: number): void;
  setCenterStrength(centerStrength: number): void;
  setLocalDepth(localDepth: number): void;
  setLocalRoot(localRoot: string | null): void;
  setControlsOpen(controlsOpen: boolean): void;
  setColorGroups(colorGroups: GraphColorGroup[]): void;
  setLocalForelinks(localForelinks: boolean): void;
  setLocalBacklinks(localBacklinks: boolean): void;
  setLocalInterlinks(localInterlinks: boolean): void;
  setNodeSizeMult(nodeSizeMult: number): void;
  setLineSizeMult(lineSizeMult: number): void;
  setTextFadeMult(textFadeMult: number): void;
  setControls(patch: Partial<GraphControlsData>): void;
  resetControls(): void;
  toViewState(): GraphControlsData & { type: "graph" };
}

export const DEFAULT_GRAPH_CONTROLS: GraphControlsData = Object.freeze({
  query: "",
  local: false,
  showOrphans: true,
  showTags: false,
  showFolders: false,
  showAttach: false,
  hideUnresolved: false,
  showArrows: false,
  overviewLandmarks: false,
  labelHalo: true,
  layoutMode: "auto",
  repelStrength: 10,
  linkDistance: 250,
  linkStrength: 1,
  centerStrength: 0.52,
  localDepth: 1,
  localRoot: null,
  controlsOpen: true,
  colorGroups: [],
  localForelinks: true,
  localBacklinks: true,
  localInterlinks: false,
  nodeSizeMult: 1,
  lineSizeMult: 1,
  textFadeMult: 0,
});

export function sanitizeGraphControls(
  initial?: Partial<GraphControlsData>,
): GraphControlsData {
  if (!initial) return { ...DEFAULT_GRAPH_CONTROLS };
  return {
    ...DEFAULT_GRAPH_CONTROLS,
    ...initial,
    layoutMode:
      initial.layoutMode === "classic" ||
      initial.layoutMode === "clustered" ||
      initial.layoutMode === "auto"
        ? initial.layoutMode
        : DEFAULT_GRAPH_CONTROLS.layoutMode,
    localDepth: Math.max(
      1,
      Math.min(5, initial.localDepth ?? DEFAULT_GRAPH_CONTROLS.localDepth),
    ),
    repelStrength:
      initial.repelStrength && initial.repelStrength > 0
        ? initial.repelStrength
        : DEFAULT_GRAPH_CONTROLS.repelStrength,
    linkDistance:
      initial.linkDistance && initial.linkDistance >= 30
        ? initial.linkDistance
        : DEFAULT_GRAPH_CONTROLS.linkDistance,
    linkStrength:
      initial.linkStrength && initial.linkStrength > 0
        ? initial.linkStrength
        : DEFAULT_GRAPH_CONTROLS.linkStrength,
    centerStrength:
      initial.centerStrength && initial.centerStrength > 0
        ? initial.centerStrength
        : DEFAULT_GRAPH_CONTROLS.centerStrength,
    colorGroups: initial.colorGroups ? initial.colorGroups.map((g) => ({ ...g })) : [],
  };
}

export function createGraphLeafState(
  initial?: Partial<GraphControlsData>,
): GraphLeafStateController {
  const stateSignal = signal<GraphControlsData>(sanitizeGraphControls(initial));
  const listeners = new Set<GraphControlsListener>();

  const update = (next: GraphControlsData): void => {
    const prev = stateSignal.peek();
    stateSignal.set(next);
    for (const listener of Array.from(listeners)) {
      listener(next, prev);
    }
  };

  const patch = (partial: Partial<GraphControlsData>): void => {
    update({ ...stateSignal.peek(), ...partial });
  };

  return {
    signal: stateSignal,
    getState: () => stateSignal.peek(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setQuery: (query) => patch({ query }),
    setLocal: (local) => patch({ local }),
    setShowOrphans: (showOrphans) => patch({ showOrphans }),
    setShowTags: (showTags) => patch({ showTags }),
    setShowFolders: (showFolders) => patch({ showFolders }),
    setShowAttach: (showAttach) => patch({ showAttach }),
    setHideUnresolved: (hideUnresolved) => patch({ hideUnresolved }),
    setShowArrows: (showArrows) => patch({ showArrows }),
    setOverviewLandmarks: (overviewLandmarks) => patch({ overviewLandmarks }),
    setLabelHalo: (labelHalo) => patch({ labelHalo }),
    setLayoutMode: (layoutMode) => patch({ layoutMode }),
    setRepelStrength: (repelStrength) => patch({ repelStrength }),
    setLinkDistance: (linkDistance) => patch({ linkDistance }),
    setLinkStrength: (linkStrength) => patch({ linkStrength }),
    setCenterStrength: (centerStrength) => patch({ centerStrength }),
    setLocalDepth: (localDepth) => patch({ localDepth }),
    setLocalRoot: (localRoot) => patch({ localRoot }),
    setControlsOpen: (controlsOpen) => patch({ controlsOpen }),
    setColorGroups: (colorGroups) => patch({ colorGroups }),
    setLocalForelinks: (localForelinks) => patch({ localForelinks }),
    setLocalBacklinks: (localBacklinks) => patch({ localBacklinks }),
    setLocalInterlinks: (localInterlinks) => patch({ localInterlinks }),
    setNodeSizeMult: (nodeSizeMult) => patch({ nodeSizeMult }),
    setLineSizeMult: (lineSizeMult) => patch({ lineSizeMult }),
    setTextFadeMult: (textFadeMult) => patch({ textFadeMult }),
    setControls: (partial) => patch(partial),
    resetControls: () => update({ ...DEFAULT_GRAPH_CONTROLS, colorGroups: [] }),
    toViewState: () => ({
      type: "graph" as const,
      ...stateSignal.peek(),
    }),
  };
}
