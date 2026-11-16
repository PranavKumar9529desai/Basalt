import type { TabsState } from "../../types";

export interface DocksSlice {
  dockBuildDefaults: TabsState["dockBuildDefaults"];
  dockOpenView: TabsState["dockOpenView"];
  dockCloseTab: TabsState["dockCloseTab"];
  dockActivateTab: TabsState["dockActivateTab"];
  dockReorderTabs: TabsState["dockReorderTabs"];
  dockSplitGroup: TabsState["dockSplitGroup"];
  dockMergeTab: TabsState["dockMergeTab"];
  dockSetPinned: TabsState["dockSetPinned"];
  dockSetCollapsed: TabsState["dockSetCollapsed"];
  dockSetWidth: TabsState["dockSetWidth"];
  dockResizeGroups: TabsState["dockResizeGroups"];
  dockOpenInPane: TabsState["dockOpenInPane"];
}

/** Zustand set/get types for slice action creators. */
export type SetState = (
  fn: (state: TabsState) => Partial<TabsState> | TabsState,
) => void;
export type GetState = () => TabsState;
