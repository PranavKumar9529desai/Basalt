import { createContext, useContext } from "react";
import { useStore, type StoreApi } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import type { GraphColorGroup, GraphLayoutMode, GraphMapLens } from "../types";
import { migrateLayoutMode } from "../lib/layoutModeMigration";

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
  mapLens: GraphMapLens | null;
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

export interface GraphControlsActions {
  setQuery: (query: string) => void;
  setLocal: (local: boolean) => void;
  setShowOrphans: (showOrphans: boolean) => void;
  setShowTags: (showTags: boolean) => void;
  setShowFolders: (showFolders: boolean) => void;
  setShowAttach: (showAttach: boolean) => void;
  setHideUnresolved: (hideUnresolved: boolean) => void;
  setShowArrows: (showArrows: boolean) => void;
  setOverviewLandmarks: (overviewLandmarks: boolean) => void;
  setLabelHalo: (labelHalo: boolean) => void;
  setLayoutMode: (layoutMode: GraphLayoutMode) => void;
  setMapLens: (mapLens: GraphMapLens | null) => void;
  setRepelStrength: (repelStrength: number) => void;
  setLinkDistance: (linkDistance: number) => void;
  setLinkStrength: (linkStrength: number) => void;
  setCenterStrength: (centerStrength: number) => void;
  setLocalDepth: (localDepth: number) => void;
  setLocalRoot: (localRoot: string | null) => void;
  setControlsOpen: (controlsOpen: boolean) => void;
  setColorGroups: (colorGroups: GraphColorGroup[]) => void;
  setLocalForelinks: (localForelinks: boolean) => void;
  setLocalBacklinks: (localBacklinks: boolean) => void;
  setLocalInterlinks: (localInterlinks: boolean) => void;
  setNodeSizeMult: (nodeSizeMult: number) => void;
  setLineSizeMult: (lineSizeMult: number) => void;
  setTextFadeMult: (textFadeMult: number) => void;
  setControls: (patch: Partial<GraphControlsData>) => void;
  resetControls: () => void;
  toViewState: () => GraphControlsData & { type: "graph" };
}

export type GraphLeafState = GraphControlsData & GraphControlsActions;

export const DEFAULT_GRAPH_CONTROLS: GraphControlsData = {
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
  mapLens: null,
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
};

function sanitizeInitialControls(
  initial?: Partial<GraphControlsData>,
): GraphControlsData {
  if (!initial) return { ...DEFAULT_GRAPH_CONTROLS };
  return {
    ...DEFAULT_GRAPH_CONTROLS,
    ...initial,
    layoutMode: migrateLayoutMode(initial.layoutMode),
    mapLens:
      initial.mapLens === "folders" ||
      initial.mapLens === "tags" ||
      initial.mapLens === "communities"
        ? initial.mapLens
        : null,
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
    colorGroups: initial.colorGroups ?? [],
  };
}

export function createGraphLeafStore(
  initial?: Partial<GraphControlsData>,
): StoreApi<GraphLeafState> {
  const seed = sanitizeInitialControls(initial);
  return createStore<GraphLeafState>()(
    subscribeWithSelector((set, get) => ({
      ...seed,
      setQuery: (query) => set({ query }),
      setLocal: (local) => set({ local }),
      setShowOrphans: (showOrphans) => set({ showOrphans }),
      setShowTags: (showTags) => set({ showTags }),
      setShowFolders: (showFolders) => set({ showFolders }),
      setShowAttach: (showAttach) => set({ showAttach }),
      setHideUnresolved: (hideUnresolved) => set({ hideUnresolved }),
      setShowArrows: (showArrows) => set({ showArrows }),
      setOverviewLandmarks: (overviewLandmarks) => set({ overviewLandmarks }),
      setLabelHalo: (labelHalo) => set({ labelHalo }),
      setLayoutMode: (layoutMode) => set({ layoutMode }),
      setMapLens: (mapLens) => set({ mapLens }),
      setRepelStrength: (repelStrength) => set({ repelStrength }),
      setLinkDistance: (linkDistance) => set({ linkDistance }),
      setLinkStrength: (linkStrength) => set({ linkStrength }),
      setCenterStrength: (centerStrength) => set({ centerStrength }),
      setLocalDepth: (localDepth) => set({ localDepth }),
      setLocalRoot: (localRoot) => set({ localRoot }),
      setControlsOpen: (controlsOpen) => set({ controlsOpen }),
      setColorGroups: (colorGroups) => set({ colorGroups }),
      setLocalForelinks: (localForelinks) => set({ localForelinks }),
      setLocalBacklinks: (localBacklinks) => set({ localBacklinks }),
      setLocalInterlinks: (localInterlinks) => set({ localInterlinks }),
      setNodeSizeMult: (nodeSizeMult) => set({ nodeSizeMult }),
      setLineSizeMult: (lineSizeMult) => set({ lineSizeMult }),
      setTextFadeMult: (textFadeMult) => set({ textFadeMult }),
      setControls: (patch) => set((s) => ({ ...s, ...patch })),
      resetControls: () => set({ ...DEFAULT_GRAPH_CONTROLS }),
      toViewState: () => {
        const s = get();
        return {
          type: "graph" as const,
          query: s.query,
          local: s.local,
          showOrphans: s.showOrphans,
          showTags: s.showTags,
          showFolders: s.showFolders,
          showAttach: s.showAttach,
          hideUnresolved: s.hideUnresolved,
          showArrows: s.showArrows,
          overviewLandmarks: s.overviewLandmarks,
          labelHalo: s.labelHalo,
          layoutMode: s.layoutMode,
          mapLens: s.mapLens,
          repelStrength: s.repelStrength,
          linkDistance: s.linkDistance,
          linkStrength: s.linkStrength,
          centerStrength: s.centerStrength,
          localDepth: s.localDepth,
          localRoot: s.localRoot,
          controlsOpen: s.controlsOpen,
          colorGroups: s.colorGroups,
          localForelinks: s.localForelinks,
          localBacklinks: s.localBacklinks,
          localInterlinks: s.localInterlinks,
          nodeSizeMult: s.nodeSizeMult,
          lineSizeMult: s.lineSizeMult,
          textFadeMult: s.textFadeMult,
        };
      },
    })),
  );
}

export const GraphLeafContext = createContext<StoreApi<GraphLeafState> | null>(
  null,
);

export function useGraphLeafStoreApi(): StoreApi<GraphLeafState> {
  const store = useContext(GraphLeafContext);
  if (!store) {
    throw new Error("useGraphLeafStore must be used within GraphLeafContext");
  }
  return store;
}

export function useGraphLeafStore<T>(
  selector: (state: GraphLeafState) => T,
): T {
  const store = useGraphLeafStoreApi();
  return useStore(store, selector);
}
