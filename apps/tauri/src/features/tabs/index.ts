export { TabsBar } from "./components/TabsBar";
export { PaneRenderer } from "./components/PaneRenderer";
export type { ViewRenderContext } from "./components/PaneRenderer";
export { TabDragGhost } from "./components/TabDragGhost";
export { useTabPersistence } from "./hooks/useTabPersistence";
export { restoreTabWorkspace } from "./lib/restoreWorkspace";
export {
  DockTabContextProvider,
  useDockTabContext,
} from "./lib/dockTabContext";
export type { DockTabContextValue } from "./lib/dockTabContext";
export { useDockDnd } from "./hooks/useDockDnd";
export { getTabByPath } from "./store/selectors";
export { useTabsStore } from "./store";
export type { TabsState } from "./store";
export { useRecentsStore } from "./store/recents";
export { DockRecentFiles } from "./components/DockRecentFiles";
export { collectRecentPath, classifyRecentPath } from "./lib/recentQuota";
export type { RecentFileType, RecentQuotas } from "./lib/recentQuota";
export type {
  TabModel,
  DockGroupState,
  DockTabState,
  DockState,
} from "./types";
export {
  createLeaf,
  findLeaf,
  findLeafByTab,
  collectLeaves,
} from "./lib/layoutTree";
export { computeLayoutPreset, type LayoutPresetId } from "./lib/presets";
