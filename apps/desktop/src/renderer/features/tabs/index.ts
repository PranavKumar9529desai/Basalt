export { TabStrip } from "./components/TabStrip";
export { PaneRenderer } from "./components/PaneRenderer";
export { SplitPane } from "./components/SplitPane";
export type { ViewRenderContext } from "./components/PaneRenderer";
export { TabDragGhost } from "./components/TabDragGhost";
export { restoreTabWorkspace } from "./lib/restoreWorkspace";
export {
  DockTabContextProvider,
  useDockTabContext,
} from "./lib/dockTabContext";
export type { DockTabContextValue } from "./lib/dockTabContext";
export { useDockDnd } from "./hooks/useDockDnd";
export { useDockSash } from "./hooks/useDockSash";
export { getTabByPath, selectActiveTab } from "./store/selectors";
export { projectTab, projectTabModel } from "./lib/tabRuntime";
export { useProjectedTab } from "./hooks/useProjectedTab";
export { useTabsStore } from "./store";
export type { TabsState } from "./store";
export { useRecentsStore } from "./store/recents";
export { registerFileViewStateExitListener } from "./lib/viewStateExit";
export { DockRecentFiles } from "./components/DockRecentFiles";


export type {
  TabId,
  TabModel,
  TabRuntimeState,
  TabWithRuntime,
  LeafNode,
  PaneId,
  DockGroupState,
  DockTabState,
  DockState,
  LeafViewState,
  MarkdownTabViewState,
  CanvasTabViewState,
  KanbanTabViewState,
  DrawingTabViewState,
} from "./types";
export {
  createLeaf,
  findLeaf,
  findLeafByTab,
  collectLeaves,
  bandEdgePaneIds,
  adjacentPane,
} from "./lib/layoutTree";
export type { PaneDirection } from "./lib/layoutTree";

