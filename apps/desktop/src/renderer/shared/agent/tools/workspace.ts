/**
 * Workspace-shape tools: `app_state`, `list_tabs`, `tab_activate`, `note_open`,
 * `tab_close`, `editor_state`.
 *
 * They read the live imperative workspace registered at boot (leaves across
 * main, left and right). Editor state still resolves through the controller
 * registry.
 */
import { getEditorControllerRegistry } from "../../../features/editor/runtime";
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
import { workspaceGeometrySummary } from "./paneGeometry";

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
      dirty: path
        ? (getAppRuntime()?.app.documentAuthority.isDirty(path) ?? false)
        : false,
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
  if (!runtime) {
    return {
      activePaneId: null,
      panes: 0,
      openTabs: 0,
      activeNote: getActiveNote(),
      splitOrientation: "single",
      splitRatio: 1,
      leaves: [],
    };
  }
  const { workspace, panes } = runtime;
  const openTabs = panes.reduce((sum, pane) => sum + pane.leaves.length, 0);
  const geometry = workspaceGeometrySummary(workspace);
  const geometryByPane = new Map(
    geometry.panes.map((pane) => [pane.paneId, pane]),
  );
  return {
    activePaneId: workspace.activeLeaf
      ? paneIdOfLeaf(workspace.activeLeaf)
      : null,
    panes: panes.length,
    openTabs,
    activeNote: getActiveNote(),
    splitOrientation: geometry.splitOrientation,
    splitRatio: geometry.splitRatio,
    leaves: panes.map((pane) => {
      const clamped = clampList(pane.leaves);
      const paneBox = geometryByPane.get(pane.paneId);
      return {
        paneId: pane.paneId,
        side: pane.side,
        activeTabId: pane.activeTabId,
        tabCount: pane.leaves.length,
        x: paneBox?.x ?? 0,
        y: paneBox?.y ?? 0,
        width: paneBox?.width ?? 0,
        height: paneBox?.height ?? 0,
        ratio: paneBox?.ratio ?? 1,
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
  if (!runtime) return clampList([], args.limit);
  const rows = runtime.panes.flatMap((pane) => pane.leaves);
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
  }
  throw new Error(
    `tab_close: no open tab for ${target}. Use list_tabs (or search) to pick a path.`,
  );
}

export function editorState(): unknown {
  const note = getActiveNote();
  const path = note?.path;
  // Controllers register by leaf id (non-stacked panes mount every tab at
  // once, so a path lookup can land on a hidden sibling tab); resolve the
  // navigation leaf's own controller first, then fall back to the path.
  const workspace = getAppRuntime()?.workspace;
  const navLeaf = workspace?.mostRecentNavigationLeaf ?? workspace?.activeLeaf;
  const editors = getEditorControllerRegistry();
  const controller =
    (navLeaf ? editors?.get(navLeaf.id) : undefined) ??
    (path ? editors?.findByPath(path) : undefined);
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
    dirty: path ? (getAppRuntime()?.app.documentAuthority.isDirty(path) ?? false) : false,
    deferred: false,
    viewType: tab?.viewType ?? null,
    hasEditor: Boolean(view),
  };
}
