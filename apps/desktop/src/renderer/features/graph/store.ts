import { create } from "zustand";
import type { GraphColorGroup, GraphColorMode } from "./types";

export interface GraphControlsData {
  query: string;
  local: boolean;
  showOrphans: boolean;
  showTags: boolean;
  showFolders: boolean;
  showAttach: boolean;
  hideUnresolved: boolean;
  showArrows: boolean;
  repelStrength: number;
  linkDistance: number;
  linkStrength: number;
  centerStrength: number;
  localDepth: number;
  localRoot: string | null;
  colorMode: GraphColorMode;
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
  setRepelStrength: (repelStrength: number) => void;
  setLinkDistance: (linkDistance: number) => void;
  setLinkStrength: (linkStrength: number) => void;
  setCenterStrength: (centerStrength: number) => void;
  setLocalDepth: (localDepth: number) => void;
  setLocalRoot: (localRoot: string | null) => void;
  setColorMode: (colorMode: GraphColorMode) => void;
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
}

export type GraphControlsState = GraphControlsData & GraphControlsActions;

export const DEFAULT_GRAPH_CONTROLS: GraphControlsData = {
  query: "",
  local: false,
  showOrphans: true,
  showTags: false,
  showFolders: false,
  showAttach: false,
  hideUnresolved: true,
  showArrows: false,
  repelStrength: 10,
  linkDistance: 250,
  linkStrength: 1,
  centerStrength: 0.52,
  localDepth: 2,
  localRoot: null,
  colorMode: "single",
  controlsOpen: true,
  colorGroups: [],
  localForelinks: true,
  localBacklinks: true,
  localInterlinks: true,
  nodeSizeMult: 1,
  lineSizeMult: 1,
  textFadeMult: 0,
};

export const useGraphControlsStore = create<GraphControlsState>((set) => ({
  ...DEFAULT_GRAPH_CONTROLS,
  setQuery: (query) => set({ query }),
  setLocal: (local) => set({ local }),
  setShowOrphans: (showOrphans) => set({ showOrphans }),
  setShowTags: (showTags) => set({ showTags }),
  setShowFolders: (showFolders) => set({ showFolders }),
  setShowAttach: (showAttach) => set({ showAttach }),
  setHideUnresolved: (hideUnresolved) => set({ hideUnresolved }),
  setShowArrows: (showArrows) => set({ showArrows }),
  setRepelStrength: (repelStrength) => set({ repelStrength }),
  setLinkDistance: (linkDistance) => set({ linkDistance }),
  setLinkStrength: (linkStrength) => set({ linkStrength }),
  setCenterStrength: (centerStrength) => set({ centerStrength }),
  setLocalDepth: (localDepth) => set({ localDepth }),
  setLocalRoot: (localRoot) => set({ localRoot }),
  setColorMode: (colorMode) => set({ colorMode }),
  setControlsOpen: (controlsOpen) => set({ controlsOpen }),
  setColorGroups: (colorGroups) => set({ colorGroups }),
  setLocalForelinks: (localForelinks) => set({ localForelinks }),
  setLocalBacklinks: (localBacklinks) => set({ localBacklinks }),
  setLocalInterlinks: (localInterlinks) => set({ localInterlinks }),
  setNodeSizeMult: (nodeSizeMult) => set({ nodeSizeMult }),
  setLineSizeMult: (lineSizeMult) => set({ lineSizeMult }),
  setTextFadeMult: (textFadeMult) => set({ textFadeMult }),
  setControls: (patch) => set((s) => ({ ...s, ...patch })),
  resetControls: () => set(DEFAULT_GRAPH_CONTROLS),
}));

export const selectControlsOpen = (s: GraphControlsState) => s.controlsOpen;
export const selectQuery = (s: GraphControlsState) => s.query;
export const selectColorMode = (s: GraphControlsState) => s.colorMode;
