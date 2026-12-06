import type { TabId, TabModel, TabRuntimeState } from "../types";

/** Address of the placeholder view Obsidian calls "New tab". */
export const EMPTY_TAB_PATH = "view://empty";
export const EMPTY_VIEW_TYPE = "empty";
export const EMPTY_TAB_TITLE = "New tab";

export function isEmptyTab(
  tab: Pick<TabModel, "path" | "viewType">,
): boolean {
  return tab.viewType === EMPTY_VIEW_TYPE || tab.path === EMPTY_TAB_PATH;
}

export function createEmptyTabModel(
  id: TabId,
  timestamp = Date.now(),
): TabModel {
  return {
    id,
    path: EMPTY_TAB_PATH,
    title: EMPTY_TAB_TITLE,
    viewType: EMPTY_VIEW_TYPE,
    viewMode: "edit",
    isPinned: false,
    createdAt: timestamp,
    history: [
      {
        path: EMPTY_TAB_PATH,
        title: EMPTY_TAB_TITLE,
        viewType: EMPTY_VIEW_TYPE,
        viewMode: "edit",
        timestamp,
      },
    ],
    historyIndex: 0,
  };
}

export function createEmptyTabRuntime(
  timestamp = Date.now(),
): TabRuntimeState {
  return {
    isDirty: false,
    lastAccessedAt: timestamp,
    docEpoch: 0,
  };
}
