/**
 * Workspace-shape tools: `app_state`, `list_tabs`, `tab_activate`, `note_open`,
 * `tab_close`, `editor_state`.
 *
 * They read the live imperative workspace registered at boot (leaves across
 * main, left and right), falling back to the legacy tabs store before boot
 * or in tests. Editor state still resolves through the controller registry.
 */
import {
  collectLeaves,
  useTabsStore,
  type LeafNode,
  type TabModel,
  type TabsState,
} from "../../../features/tabs";
import { editorControllerRegistry } from "../../../features/editor";
import { getActiveNote } from "../../hooks/useActiveNote";
import { openNote } from "../../actions/workspaceActions";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import {
  leafPath,
  leafTitle,
  paneIdOfLeaf,
  sideOfLeaf,
  tabsOfLeaf,
} from "../../actions/workspaceLeaves";
import { clampList } from "../output";

export interface TabRow {
  id: string;
  path: string;
  title: string;
  viewType: string;
  dirty: boolean;
  active: boolean;
  deferred: boolean;
  pinned: boolean;
  empty: boolean;
}

function tabsOf(state: TabsState, leaf: LeafNode): TabRow[] {
  const activeTabId = leaf.tabGroup.activeTabId;
  const rows: TabRow[] = [];
  for (const tabId of leaf.tabGroup.tabIds) {
    const tab = (state.tabs as Record<string, TabModel | undefined>)[tabId];
    if (!tab) continue;
    const runtime = state.tabRuntime[tabId];
    rows.push({
      id: tab.id,
      path: tab.path,
      title: tab.title,
      viewType: tab.viewType,
      dirty: runtime?.isDirty === true,
      active: tabId === activeTabId,
      deferred: runtime?.isDeferred === true,
      pinned: tab.isPinned,
      empty: tab.viewType === "empty",
    });
  }
  return rows;
}

interface RuntimeTabRow extends TabRow {
  leafId: string;
  paneId: string;
  side: string;
}

function runtimePanes() {
  const runtime = getAppRuntime();
  if (!runtime) return null;
  const workspace = runtime.workspace;
  const panes = new Map<
    string,
    {
      paneId: string;
      side: string;
      leaves: RuntimeTabRow[];
      activeTabId: string | null;
    }
  >();
  for (const leaf of workspace.getAllLeaves()) {
    const pane = tabsOfLeaf(leaf);
    if (!pane) continue;
    const path = leafPath(leaf);
    let entry = panes.get(pane.id);
    if (!entry) {
      entry = {
        paneId: pane.id,
        side: sideOfLeaf(leaf),
        leaves: [],
        activeTabId: pane.getActiveLeaf()?.id ?? null,
      };
      panes.set(pane.id, entry);
    }
    entry.leaves.push({
      id: leaf.id,
      leafId: leaf.id,
      paneId: pane.id,
      side: sideOfLeaf(leaf),
      path,
      title: leafTitle(leaf),
      viewType: leaf.viewType,
      dirty: path ? editorControllerRegistry.isPathDirty(path) : false,
      active: leaf === pane.getActiveLeaf(),
      deferred: false,
      pinned: leaf.pinned,
      empty: leaf.viewType === "empty",
    });
  }
  return { workspace, panes: [...panes.values()] };
}

export function appState(): unknown {
  const runtime = runtimePanes();
  if (runtime) {
    const { workspace, panes } = runtime;
    const openTabs = panes.reduce((sum, pane) => sum + pane.leaves.length, 0);
    return {
      activePaneId: workspace.activeLeaf
        ? paneIdOfLeaf(workspace.activeLeaf)
        : null,
      panes: panes.length,
      openTabs,
      activeNote: getActiveNote(),
      leaves: panes.map((pane) => {
        const clamped = clampList(pane.leaves);
        return {
          paneId: pane.paneId,
          side: pane.side,
          activeTabId: pane.activeTabId,
          tabCount: pane.leaves.length,
          truncated: clamped.truncated,
          tabs: clamped.items.map((row) => ({
            path: row.path,
            title: row.title,
            dirty: row.dirty,
            active: row.active,
          })),
        };
      }),
    };
  }
  const state = useTabsStore.getState();
  const leaves = collectLeaves(state.root);
  return {
    activePaneId: state.activePaneId,
    panes: leaves.length,
    openTabs: Object.keys(state.tabs).length,
    activeNote: getActiveNote(),
    leaves: leaves.map((leaf) => {
      const rows = tabsOf(state, leaf);
      const clamped = clampList(rows);
      return {
        paneId: leaf.id,
        activeTabId: leaf.tabGroup.activeTabId,
        tabCount: rows.length,
        truncated: clamped.truncated,
        tabs: clamped.items.map((row) => ({
          path: row.path,
          title: row.title,
          dirty: row.dirty,
          active: row.active,
        })),
      };
    }),
  };
}

export function listTabs(args: { limit?: number }): unknown {
  const runtime = runtimePanes();
  if (runtime) {
    const rows = runtime.panes.flatMap((pane) => pane.leaves);
    return clampList(rows, args.limit);
  }
  const state = useTabsStore.getState();
  const rows: Array<TabRow & { leafId: string }> = [];
  for (const leaf of collectLeaves(state.root)) {
    for (const row of tabsOf(state, leaf))
      rows.push({ leafId: leaf.id, ...row });
  }
  return clampList(rows, args.limit);
}

/**
 * Open (or focus) the note at `path` through the same action the quick
 * switcher uses, so `line` reveals and the tab bookkeeping are the app's own.
 * Editor tools can only read a mounted view; this is how any vault note enters
 * that state.
 */
export async function noteOpen(args: {
  path: string;
  line?: number;
  mode?: "current" | "tab" | "split";
}): Promise<unknown> {
  const target = args.path.trim();
  if (!target)
    throw new Error("note_open: `path` is required (vault-relative)");
  const tabId = await openNote(target, {
    line: args.line,
    mode: args.mode ?? "tab",
  });
  return {
    path: target,
    tabId,
    mode: args.mode ?? "tab",
    line: args.line ?? null,
  };
}

/**
 * Activate the open tab for `path`, mounting a deferred editor on the way.
 * Editor tools can only read a mounted view, so this is the first step of any
 * live editor check that needs a note other than the one already active.
 */
export function tabActivate(args: { path: string }): unknown {
  const target = args.path.trim();
  if (!target)
    throw new Error("tab_activate: `path` is required (vault-relative)");
  const runtime = runtimePanes();
  if (runtime) {
    for (const pane of runtime.panes) {
      const row = pane.leaves.find((leaf) => leaf.path === target);
      if (!row) continue;
      const leaf = runtime.workspace.getLeafById(row.id);
      if (leaf) runtime.workspace.revealLeaf(leaf);
      return {
        path: row.path,
        tabId: row.id,
        paneId: row.paneId,
        side: row.side,
        deferred: row.deferred,
      };
    }
    throw new Error(
      `tab_activate: no open tab for ${target}. Use list_tabs (or search) to pick a path, then open it.`,
    );
  }
  const state = useTabsStore.getState();
  for (const leaf of collectLeaves(state.root)) {
    const row = tabsOf(state, leaf).find((tab) => tab.path === target);
    if (!row) continue;
    state.activateTab(row.id);
    return {
      path: row.path,
      tabId: row.id,
      paneId: leaf.id,
      deferred: row.deferred,
    };
  }
  throw new Error(
    `tab_activate: no open tab for ${target}. Use list_tabs (or search) to pick a path, then open it.`,
  );
}

/**
 * Close the tab for `path`. Opening without closing leaves the user's workspace
 * littered with tabs a scenario needed for one assertion, so this pairs with
 * `note_open`. A dirty tab is refused unless `force` is set: the buffer is the
 * only copy of unsaved text.
 */
export function tabClose(args: { path: string; force?: boolean }): unknown {
  const target = args.path.trim();
  if (!target)
    throw new Error("tab_close: `path` is required (vault-relative)");
  const runtime = runtimePanes();
  if (runtime) {
    for (const pane of runtime.panes) {
      const row = pane.leaves.find((leaf) => leaf.path === target);
      if (!row) continue;
      const force = args.force === true;
      if (row.dirty && !force) {
        return {
          path: row.path,
          tabId: row.id,
          closed: false,
          reason: "tab is dirty; pass force:true to discard the buffer",
        };
      }
      if (row.pinned && !force) {
        return {
          path: row.path,
          tabId: row.id,
          closed: false,
          reason: "tab is pinned; pass force:true to close it anyway",
        };
      }
      const leaf = runtime.workspace.getLeafById(row.id);
      if (leaf) runtime.workspace.closeLeaf(leaf);
      return { path: row.path, tabId: row.id, closed: true };
    }
    throw new Error(
      `tab_close: no open tab for ${target}. Use list_tabs (or search) to pick a path.`,
    );
  }
  const state = useTabsStore.getState();
  for (const leaf of collectLeaves(state.root)) {
    const row = tabsOf(state, leaf).find((tab) => tab.path === target);
    if (!row) continue;
    const force = args.force === true;
    if (row.dirty && !force) {
      return {
        path: row.path,
        tabId: row.id,
        closed: false,
        reason: "tab is dirty; pass force:true to discard the buffer",
      };
    }
    state.closeTab(row.id, { force });
    return { path: row.path, tabId: row.id, closed: true };
  }
  throw new Error(
    `tab_close: no open tab for ${target}. Use list_tabs (or search) to pick a path.`,
  );
}

export function editorState(): unknown {
  const note = getActiveNote();
  const path = note?.path;
  const controller = path
    ? editorControllerRegistry.findByPath(path)
    : undefined;
  const view = controller?.getView?.();
  const doc = view?.state.doc;
  const head = view?.state.selection.main.head ?? 0;
  const line = view ? doc?.lineAt(head) : undefined;
  const tab = controller?.activeTab?.();

  return {
    path: path ?? null,
    title: note?.name ?? null,
    lines: doc?.lines ?? 0,
    chars: doc?.length ?? 0,
    cursor: line ? { line: line.number, column: head - line.from + 1 } : null,
    selectionChars: view
      ? view.state.selection.ranges.reduce(
          (sum, range) => sum + (range.to - range.from),
          0,
        )
      : 0,
    dirty: path ? editorControllerRegistry.isPathDirty(path) : false,
    deferred: tab
      ? useTabsStore.getState().tabRuntime[tab.id]?.isDeferred === true
      : false,
    viewType: tab?.viewType ?? null,
    hasEditor: Boolean(view),
  };
}
