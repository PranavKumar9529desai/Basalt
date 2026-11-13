/**
 * Workspace-shape tools: `app_state`, `list_tabs`, `editor_state`.
 *
 * They read the same stores the UI renders from, through the feature barrels —
 * no DOM, no reimplemented layout logic.
 */
import { collectLeaves, useTabsStore, type LeafNode, type TabModel, type TabsState } from "../../../features/tabs";
import { editorControllerRegistry, useActiveNoteStore } from "../../../features/editor";
import { clampList } from "../output";

export interface TabRow {
  id: string;
  path: string;
  title: string;
  viewType: string;
  dirty: boolean;
  active: boolean;
  deferred: boolean;
}

function tabsOf(state: TabsState, leaf: LeafNode): TabRow[] {
  const activeTabId = leaf.tabGroup.activeTabId;
  const rows: TabRow[] = [];
  for (const tabId of leaf.tabGroup.tabIds) {
    const tab = (state.tabs as Record<string, TabModel | undefined>)[tabId];
    if (!tab) continue;
    rows.push({
      id: tab.id,
      path: tab.path,
      title: tab.title,
      viewType: tab.viewType,
      dirty: tab.isDirty,
      active: tabId === activeTabId,
      deferred: tab.isDeferred === true,
    });
  }
  return rows;
}

export function appState(): unknown {
  const state = useTabsStore.getState();
  const leaves = collectLeaves(state.root);
  return {
    activePaneId: state.activePaneId,
    panes: leaves.length,
    openTabs: Object.keys(state.tabs).length,
    activeNote: useActiveNoteStore.getState().activeNote,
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
  const state = useTabsStore.getState();
  const rows: Array<TabRow & { leafId: string }> = [];
  for (const leaf of collectLeaves(state.root)) {
    for (const row of tabsOf(state, leaf)) rows.push({ leafId: leaf.id, ...row });
  }
  return clampList(rows, args.limit);
}

export function editorState(): unknown {
  const note = useActiveNoteStore.getState().activeNote;
  const path = note?.path;
  const controller = path ? editorControllerRegistry.findByPath(path) : undefined;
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
      ? view.state.selection.ranges.reduce((sum, range) => sum + (range.to - range.from), 0)
      : 0,
    dirty: path ? editorControllerRegistry.isPathDirty(path) : false,
    deferred: tab?.isDeferred === true,
    viewType: tab?.viewType ?? null,
    hasEditor: Boolean(view),
  };
}
