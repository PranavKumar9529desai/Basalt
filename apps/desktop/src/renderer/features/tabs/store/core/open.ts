import { viewRegistry } from "@workspace/views";
import type { StateCreator } from "zustand";
import type { PaneId, LayoutNode, TabId, TabModel, OpenableTabInput } from "../../types";
import type { TabsState } from "../types";
import {
  collectLeaves,
  findLeaf,
  findLeafByTab,
  mapLeaf,
} from "../../lib/layoutTree";
import { label, newTabId } from "../../lib/ids";

function nowMs() {
  return Date.now();
}

/**
 * The view for an open. Entry routing (`openNote` → `routeEntry`) always
 * supplies one; a direct store open with no explicit view and no registry
 * claim is a bug, so it throws instead of defaulting to markdown.
 */
function requiredViewType(note: OpenableTabInput): string {
  const viewType = note.viewType ?? viewRegistry.viewTypeForPath(note.path);
  if (!viewType) {
    throw new Error(`No view claims ${note.path}; open it through openNote`);
  }
  return viewType;
}

/**
 * Resolve the pane a new tab is inserted into. Falls back to the first leaf
 * when `activePaneId` is stale (references a pane no longer in the tree), so
 * `mapLeaf` can never silently no-op and strand a tab in `tabs` without a
 * group (the graph-open orphan regression). Returns null only when the tree
 * has no leaf at all, which cannot happen (root is always a leaf or split).
 */
function resolveInsertPaneId(
  root: LayoutNode,
  activePaneId: PaneId,
): PaneId | null {
  if (findLeaf(root, activePaneId)) return activePaneId;
  const leaves = collectLeaves(root);
  return leaves[0]?.id ?? null;
}

/**
 * Resolve an existing tab for an incoming note: prefer `targetId`, then
 * fall back to path lookup. Moved notes keep their original (path-derived)
 * ids, so the path fallback keeps `activateTab` from no-op'ing on a tab that
 * is already open in a different pane. Returns null when genuinely closed.
 */
function findExistingTab(tabs: Record<string, TabModel>, targetId: TabId, notePath: string): TabModel | null {
  const existing = tabs[targetId];
  if (existing) return existing;
  const byPath = Object.values(tabs).find((tab) => tab.path === notePath);
  return byPath ?? null;
}

/**
 * Self-heal for an orphaned tab: a tab in `tabs` that no leaf's tabGroup
 * references is invisible to every pane, causing `activateTab` to silently
 * no-op. Drop the orphan from `tabs` so the caller can fall through to
 * creating and attaching a fresh tab.
 * Returns true if the tab was an orphan (and was dropped), false if it is healthy.
 */
function dropOrphanTab(
  get: () => TabsState,
  set: (fn: (s: TabsState) => Partial<TabsState>) => void,
  tab: TabModel,
  context: string,
): boolean {
  if (findLeafByTab(get().root, tab.id)) return false;
  console.warn(`[${context}] tab exists but is in NO pane`, {
    id: tab.id,
    path: tab.path,
    activePaneId: get().activePaneId,
  });
  set((state) => {
    const tabs = { ...state.tabs };
    delete tabs[tab.id];
    return { tabs, persistVersion: state.persistVersion + 1 };
  });
  return true;
}

/**
 * Reconcile transient focus, rename, line, and stale-leafType state onto an
 * existing tab in a single state transaction.
 */
function reconcileIncoming(
  set: (fn: (s: TabsState) => Partial<TabsState>) => void,
  tabId: TabId,
  note: OpenableTabInput,
): void {
  set((s) => {
    const existing = s.tabs[tabId];
    if (!existing) return s;
    let updated = existing;
    if (typeof note.line === "number" && existing.line !== note.line) {
      updated = { ...updated, line: note.line };
    }
    if (note.subpath && existing.subpath !== note.subpath) {
      updated = { ...updated, subpath: note.subpath };
    }
    if (note.focusOnOpen && !existing.focusOnOpen) {
      updated = { ...updated, focusOnOpen: true };
    }
    if (note.renameOnOpen && !existing.renameOnOpen) {
      updated = { ...updated, renameOnOpen: true };
    }
    if (note.viewType && note.viewType !== existing.viewType) {
      updated = { ...updated, viewType: note.viewType };
    }
    if (note.viewState && !existing.viewState) {
      updated = { ...updated, viewState: note.viewState };
    }
    if (updated === existing) return s;
    return {
      tabs: {
        ...s.tabs,
        [tabId]: updated,
      },
    };
  });
}


export interface OpenSlice {
  openInPreview: TabsState["openInPreview"];
  openPinned: TabsState["openPinned"];
  openView: TabsState["openView"];
}

export const createOpenSlice: StateCreator<TabsState, [], [], OpenSlice> = (
  set,
  get,
) => ({
  openInPreview: (note, options) => {
    const activate = options?.activate ?? true;
    const incomingTabId = newTabId(note.path);

    let existingTab = findExistingTab(get().tabs, incomingTabId, note.path);
    if (existingTab) {
      if (dropOrphanTab(get, set, existingTab, "openInPreview")) {
        // Orphan dropped; fall through to create and attach fresh tab
      } else {
        reconcileIncoming(set, existingTab.id, note);
        if (activate) get().activateTab(existingTab.id);
        return existingTab.id;
      }
    }

    set((state) => {
      const tabs = { ...state.tabs };
      const timestamp = nowMs();

      // Preview eviction happens within the ACTIVE leaf's tab group.
      const paneId =
        resolveInsertPaneId(state.root, state.activePaneId) ??
        state.activePaneId;
      let inheritedHistory:
        | import("../../types").NavigationHistoryEntry[]
        | undefined;
      const root = mapLeaf(state.root, paneId, (leaf) => {
        const group = leaf.tabGroup;
        let tabIds = group.tabIds;
        let previewTabId = group.previewTabId;
        let activeTabId = group.activeTabId;

        if (previewTabId && tabs[previewTabId]) {
          const preview = tabs[previewTabId];
          if (!preview.isDirty) {
            if (preview.history) {
              const prevIdx =
                preview.historyIndex ?? preview.history.length - 1;
              inheritedHistory = preview.history.slice(0, prevIdx + 1);
            }
            delete tabs[preview.id];
            const idx = tabIds.indexOf(previewTabId);
            if (idx !== -1) {
              tabIds = [...tabIds];
              tabIds[idx] = incomingTabId;
            } else {
              tabIds = [...tabIds.filter((id) => id !== previewTabId), incomingTabId];
            }
            previewTabId = null;
          } else {
            tabs[previewTabId] = {
              ...preview,
              isPreview: false,
              isPinned: true,
            };
            previewTabId = null;
            tabIds = [...tabIds, incomingTabId];
          }
        } else {
          tabIds = [...tabIds.filter((id) => id !== previewTabId), incomingTabId];
          previewTabId = null;
        }

        if (activate) activeTabId = incomingTabId;

        return {
          ...leaf,
          tabGroup: {
            ...group,
            tabIds,
            activeTabId,
            previewTabId: incomingTabId,
          },
        };
      });

      const viewType = requiredViewType(note);
      const title = note.title ?? label(note.path);
      const newEntry = {
        path: note.path,
        title,
        viewType,
        viewMode: "edit" as const,
        line: note.line,
        timestamp,
      };
      const history = inheritedHistory
        ? [...inheritedHistory, newEntry]
        : [newEntry];
      const historyIndex = history.length - 1;

      tabs[incomingTabId] = {
        id: incomingTabId,
        path: note.path,
        title,
        viewType,
        viewMode: "edit",
        isPinned: false,
        isPreview: true,
        isDirty: false,
        createdAt: timestamp,
        lastAccessedAt: timestamp,
        history,
        historyIndex,
        docEpoch: 0,
        line: note.line,
        subpath: note.subpath,
        focusOnOpen: note.focusOnOpen,
        renameOnOpen: note.renameOnOpen,
        viewState: note.viewState,
      };

      return {
        tabs,
        root,
        activePaneId: paneId,
        persistVersion: get().persistVersion + 1,
      };
    });

    return incomingTabId;
  },

  openPinned: (note, options) => {
    const activate = options?.activate ?? true;
    const incomingTabId = newTabId(note.path);

    let existingTab = findExistingTab(get().tabs, incomingTabId, note.path);
    if (existingTab) {
      if (dropOrphanTab(get, set, existingTab, "openPinned")) {
        // Orphan dropped; fall through to create and attach fresh tab
      } else {
        reconcileIncoming(set, existingTab.id, note);
        get().pinTab(existingTab.id);
        if (activate) get().activateTab(existingTab.id);
        return existingTab.id;
      }
    }

    set((state) => {
      const tabs = { ...state.tabs };
      const timestamp = nowMs();
      const viewType = requiredViewType(note);
      const title = note.title ?? label(note.path);
      const initialEntry = {
        path: note.path,
        title,
        viewType,
        viewMode: "edit" as const,
        line: note.line,
        timestamp,
      };

      tabs[incomingTabId] = {
        id: incomingTabId,
        path: note.path,
        title,
        viewType,
        viewMode: "edit",
        isPinned: true,
        isPreview: false,
        isDirty: false,
        createdAt: timestamp,
        lastAccessedAt: timestamp,
        history: [initialEntry],
        historyIndex: 0,
        docEpoch: 0,
        line: note.line,
        subpath: note.subpath,
        focusOnOpen: note.focusOnOpen,
        renameOnOpen: note.renameOnOpen,
        viewState: note.viewState,
      };

      const paneId =
        resolveInsertPaneId(state.root, state.activePaneId) ??
        state.activePaneId;
      const root = mapLeaf(state.root, paneId, (leaf) => ({
        ...leaf,
        tabGroup: {
          ...leaf.tabGroup,
          tabIds: [...leaf.tabGroup.tabIds, incomingTabId],
          activeTabId: activate ? incomingTabId : leaf.tabGroup.activeTabId,
        },
      }));

      return {
        tabs,
        root,
        activePaneId: paneId,
        persistVersion: get().persistVersion + 1,
      };
    });

    return incomingTabId;
  },

  openView: (viewType, options) => {
    const activate = options?.activate ?? true;
    const path = options?.path ?? `view://${viewType}`;
    const incomingTabId = newTabId(path);
    const existing = findExistingTab(get().tabs, incomingTabId, path);
    if (existing) {
      if (dropOrphanTab(get, set, existing, `openView:${viewType}`)) {
        // Orphan dropped; fall through to create fresh tab
      } else if (activate) {
        get().activateTab(existing.id);
        return existing.id;
      } else {
        return existing.id;
      }
    }

    set((state) => {
      const tabs = { ...state.tabs };
      const timestamp = nowMs();
      const title = options?.title ?? viewType;
      const initialEntry = {
        path,
        title,
        viewType,
        viewMode: "edit" as const,
        timestamp,
      };

      tabs[incomingTabId] = {
        id: incomingTabId,
        path,
        title,
        viewType,
        viewMode: "edit",
        isPinned: true,
        isPreview: false,
        isDirty: false,
        createdAt: timestamp,
        lastAccessedAt: timestamp,
        history: [initialEntry],
        historyIndex: 0,
        docEpoch: 0,
      };

      const paneId =
        resolveInsertPaneId(state.root, state.activePaneId) ??
        state.activePaneId;
      const root = mapLeaf(state.root, paneId, (leaf) => ({
        ...leaf,
        tabGroup: {
          ...leaf.tabGroup,
          tabIds: [...leaf.tabGroup.tabIds, incomingTabId],
          activeTabId: activate ? incomingTabId : leaf.tabGroup.activeTabId,
        },
      }));

      return {
        tabs,
        root,
        activePaneId: paneId,
        persistVersion: get().persistVersion + 1,
      };
    });
    return incomingTabId;
  },
});
