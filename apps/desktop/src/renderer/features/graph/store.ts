import { create } from "zustand";
import type { GraphColorGroup, PersistedGraphState } from "./types";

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
  controlsOpen: boolean;
  colorGroups: GraphColorGroup[];
  localForelinks: boolean;
  localBacklinks: boolean;
  localInterlinks: boolean;
  nodeSizeMult: number;
  lineSizeMult: number;
  textFadeMult: number;
}

interface GraphControlsActions {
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

interface GraphControlsSession {
  /** One-shot local root set by `graph:open-local` before the leaf mounts. */
  pendingLocalRoot: string | null;
  setPendingLocalRoot: (path: string) => void;
  consumePendingLocalRoot: () => string | null;
}

export type GraphControlsState = GraphControlsData &
  GraphControlsActions &
  GraphControlsSession;

const DEFAULT_GRAPH_CONTROLS: GraphControlsData = {
  query: "",
  local: false,
  showOrphans: true,
  showTags: false,
  showFolders: false,
  showAttach: false,
  // Obsidian's defaults (`entry.js:147371-147380`): unresolved links resolve
  // as nodes, one hop of local graph, and no interlinks.
  hideUnresolved: false,
  showArrows: false,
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

export const useGraphControlsStore = create<GraphControlsState>((set, get) => ({
  ...DEFAULT_GRAPH_CONTROLS,
  pendingLocalRoot: null,
  setPendingLocalRoot: (pendingLocalRoot) => set({ pendingLocalRoot }),
  consumePendingLocalRoot: () => {
    const pending = get().pendingLocalRoot;
    if (pending !== null) set({ pendingLocalRoot: null });
    return pending;
  },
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

export interface GraphPersistedStatesState {
  states: Record<string, PersistedGraphState>;
  getPersistedState: (tabPath: string) => PersistedGraphState | undefined;
  setPersistedState: (tabPath: string, state: PersistedGraphState | null) => void;
  hydratePersistedStates: (states: Record<string, PersistedGraphState>) => void;
}

export const useGraphPersistedStatesStore = create<GraphPersistedStatesState>(
  (set, get) => ({
    states: {},
    getPersistedState: (tabPath) => get().states[tabPath],
    setPersistedState: (tabPath, state) =>
      set((current) => {
        const states = { ...current.states };
        if (state === null) delete states[tabPath];
        else states[tabPath] = state;
        return { states };
      }),
    hydratePersistedStates: (states) => set({ states: { ...states } }),
  }),
);
