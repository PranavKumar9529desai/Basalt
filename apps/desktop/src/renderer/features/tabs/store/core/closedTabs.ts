import type { StateCreator } from "zustand";
import type { ClosedTab } from "../../lib/closedTabs";
import type { TabId } from "../../types";
import type { TabsState } from "../types";

export interface ClosedTabsSlice {
  /** Session-only history of recently closed tabs, most recent last. */
  closedTabs: ClosedTab[];
  /** Reopen the most recently closed tab in the active pane. */
  reopenClosedTab: () => TabId | null;
}

export const createClosedTabsSlice: StateCreator<
  TabsState,
  [],
  [],
  ClosedTabsSlice
> = (set, get) => ({
  closedTabs: [],

  reopenClosedTab: () => {
    const history = get().closedTabs;
    const record = history[history.length - 1];
    if (!record) return null;

    set((state) => ({ closedTabs: state.closedTabs.slice(0, -1) }));
    const tabId = get().openTab({
      path: record.path,
      title: record.title,
      viewType: record.viewType,
      viewState: record.viewState,
      line: record.line,
      subpath: record.subpath,
    });
    if (record.isPinned) get().pinTab(tabId);
    if (record.viewMode) get().setTabViewMode(tabId, record.viewMode);
    return tabId;
  },
});
