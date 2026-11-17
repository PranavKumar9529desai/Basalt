import type { TabId, TabModel } from "../types";
import type { TabsState } from "./index";
import { findLeaf } from "../lib/layoutTree";

/**
 * Look up a tab model by file path within an ordered set of tab ids (a
 * pane's tab group).
 * Returns null if no tab is open for that path.
 *
 * Matches on the tab's `path` field: ids are opaque handles, never paths.
 */
export function getTabByPath(
  tabIds: readonly TabId[],
  tabs: Record<TabId, TabModel>,
  path: string,
): TabModel | null {
  for (const tabId of tabIds) {
    const tab = tabs[tabId];
    if (tab?.path === path) return tab;
  }
  return null;
}

/** The active tab of the focused pane, or null when no pane/tab is active. */
export function selectActiveTab(state: TabsState): TabModel | null {
  if (!state.root || !state.activePaneId) return null;
  const leaf = findLeaf(state.root, state.activePaneId);
  const tabId = leaf?.tabGroup.activeTabId;
  return tabId ? (state.tabs[tabId] ?? null) : null;
}
