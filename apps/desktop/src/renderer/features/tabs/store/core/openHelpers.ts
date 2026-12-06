import type {
  LayoutNode,
  OpenableTabInput,
  PaneId,
  TabId,
  TabModel,
} from "../../types";
import type { TabsState } from "../types";
import { collectLeaves, findLeaf, findLeafByTab, mapLeaf } from "../../lib/layoutTree";
import { isEmptyTab } from "../../lib/emptyTab";
import { DEFAULT_TAB_RUNTIME } from "../../lib/tabRuntime";
import { captureDeactivatedTabViewState } from "../../lib/tabEntry";

export function nowMs(): number {
  return Date.now();
}

export function applyTabEntry(
  s: TabsState,
  tabId: TabId,
  next: { model: TabModel; runtime: TabsState["tabRuntime"][TabId] },
) {
  return {
    tabs: { ...s.tabs, [tabId]: next.model },
    tabRuntime: { ...s.tabRuntime, [tabId]: next.runtime },
  };
}

/**
 * Resolve the pane a new tab is inserted into. Falls back to the first leaf
 * when `activePaneId` is stale (references a pane no longer in the tree),
 * preventing `mapLeaf` from silently no-oping and stranding an orphan tab.
 */
export function resolveInsertPaneId(
  root: LayoutNode,
  activePaneId: PaneId,
): PaneId | null {
  if (findLeaf(root, activePaneId)) return activePaneId;
  const leaves = collectLeaves(root);
  return leaves[0]?.id ?? null;
}

/** Index that puts a new tab immediately after the group's active tab
 *  (Obsidian's createLeafInTabGroup), not at the end of the strip. */
export function insertAfterActive(
  tabIds: TabId[],
  activeTabId: TabId | null,
): number {
  const activeIndex = activeTabId ? tabIds.indexOf(activeTabId) : -1;
  return activeIndex >= 0 ? activeIndex + 1 : tabIds.length;
}

/**
 * Reconcile transient focus, rename, line, and stale-leafType state onto an
 * existing tab in a single state transaction.
 */
export function reconcileIncoming(
  set: (fn: (s: TabsState) => Partial<TabsState>) => void,
  tabId: TabId,
  note: OpenableTabInput,
  activate = false,
): void {
  set((s) => {
    const existing = s.tabs[tabId];
    if (!existing) return s;
    const existingRuntime = s.tabRuntime[tabId] ?? DEFAULT_TAB_RUNTIME;
    let updated = existing;
    let updatedRuntime = existingRuntime;
    if (typeof note.line === "number" && existingRuntime.line !== note.line) {
      updatedRuntime = { ...updatedRuntime, line: note.line };
    }
    if (note.subpath && existingRuntime.subpath !== note.subpath) {
      updatedRuntime = { ...updatedRuntime, subpath: note.subpath };
    }
    if (note.focusOnOpen && !existingRuntime.focusOnOpen) {
      updatedRuntime = { ...updatedRuntime, focusOnOpen: true };
    }
    if (note.renameOnOpen && !existingRuntime.renameOnOpen) {
      updatedRuntime = { ...updatedRuntime, renameOnOpen: true };
    }
    if (note.viewType && note.viewType !== existing.viewType) {
      updated = { ...updated, viewType: note.viewType };
    }
    if (note.viewState && !existing.viewState) {
      updated = { ...updated, viewState: note.viewState };
    }
    if (activate) {
      const leaf = findLeafByTab(s.root, tabId);
      if (leaf) {
        const capturedTabs = captureDeactivatedTabViewState(
          s.tabs,
          leaf.tabGroup.activeTabId,
          tabId,
        );
        const nextTabs =
          updated !== existing
            ? { ...capturedTabs, [tabId]: updated }
            : capturedTabs;
        updatedRuntime = {
          ...updatedRuntime,
          lastAccessedAt: nowMs(),
          isDeferred: false,
        };
        return {
          root: mapLeaf(s.root, leaf.id, (l) => ({
            ...l,
            tabGroup: { ...l.tabGroup, activeTabId: tabId },
          })),
          activePaneId: leaf.id,
          ...(nextTabs !== s.tabs ? { tabs: nextTabs } : {}),
          tabRuntime: { ...s.tabRuntime, [tabId]: updatedRuntime },
          persistVersion: s.persistVersion + 1,
        };
      }
    }
    if (updated === existing && updatedRuntime === existingRuntime) return s;
    return {
      ...(updated !== existing
        ? { tabs: { ...s.tabs, [tabId]: updated } }
        : {}),
      ...(updatedRuntime !== existingRuntime
        ? { tabRuntime: { ...s.tabRuntime, [tabId]: updatedRuntime } }
        : {}),
    };
  });
}

/**
 * The leaf an in-place open targets (Obsidian's `getUnpinnedLeaf`): the active
 * leaf while its active tab is navigable, else the most recently active
 * visible leaf whose active tab is not pinned. Only the tab a group currently
 * shows is a candidate.
 */
export function resolveNavigationLeaf(state: TabsState): {
  leafId: PaneId;
  tabId: TabId;
} | null {
  const leaves = collectLeaves(state.root);
  const activeLeaf = findLeaf(state.root, state.activePaneId) ?? leaves[0];
  const activeTabId = activeLeaf?.tabGroup.activeTabId ?? null;
  const activeTab = activeTabId ? state.tabs[activeTabId] : undefined;
  if (activeLeaf && activeTab && !activeTab.isPinned) {
    return { leafId: activeLeaf.id, tabId: activeTab.id };
  }

  const candidates = leaves
    .map((leaf) => {
      const tabId = leaf.tabGroup.activeTabId;
      return { leafId: leaf.id, tab: tabId ? state.tabs[tabId] : undefined };
    })
    .filter(
      (candidate) => candidate.tab !== undefined && !candidate.tab.isPinned,
    )
    .sort(
      (a, b) =>
        (state.tabRuntime[b.tab?.id ?? ""]?.lastAccessedAt ?? 0) -
        (state.tabRuntime[a.tab?.id ?? ""]?.lastAccessedAt ?? 0),
    );
  const winner = candidates[0];
  if (!winner?.tab) return null;
  return { leafId: winner.leafId, tabId: winner.tab.id };
}

/** The group's most recent tab when it is the empty placeholder. */
export function reusableEmptyTab(
  state: TabsState,
  paneId: PaneId,
): TabModel | null {
  const leaf = findLeaf(state.root, paneId);
  const activeId = leaf?.tabGroup.activeTabId;
  if (!activeId) return null;
  const tab = state.tabs[activeId];
  return tab && isEmptyTab(tab) && !tab.isPinned ? tab : null;
}
