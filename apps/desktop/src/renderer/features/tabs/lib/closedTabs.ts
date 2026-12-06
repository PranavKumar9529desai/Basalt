import type {
  LeafViewState,
  NoteViewMode,
  TabModel,
  TabRuntimeState,
} from "../types";
import { isEmptyTab } from "./emptyTab";
import { asViewState } from "./tabEntry";

/** Session-scoped cap: reopening walks back through the most recent closes. */
export const CLOSED_TAB_LIMIT = 20;

/** Enough of a closed tab to reopen an independent view of its document. */
export interface ClosedTab {
  path: string;
  title: string;
  viewType: string;
  viewMode?: NoteViewMode;
  viewState?: LeafViewState;
  isPinned: boolean;
  line?: number;
  subpath?: string;
}

export function closedTabFrom(
  tab: TabModel,
  runtime?: TabRuntimeState,
  harvestedViewState?: unknown,
): ClosedTab | null {
  if (isEmptyTab(tab)) return null;
  return {
    path: tab.path,
    title: tab.title,
    viewType: tab.viewType,
    viewMode: tab.viewMode,
    viewState: asViewState(harvestedViewState) ?? tab.viewState,
    isPinned: tab.isPinned,
    ...(runtime?.line !== undefined ? { line: runtime.line } : {}),
    ...(runtime?.subpath !== undefined ? { subpath: runtime.subpath } : {}),
  };
}

export function appendClosedTabs(
  history: readonly ClosedTab[],
  entries: readonly ClosedTab[],
): ClosedTab[] {
  if (entries.length === 0) return [...history];
  return [...history, ...entries].slice(-CLOSED_TAB_LIMIT);
}

export function closedTabRecords(
  tabs: Readonly<Record<string, TabModel>>,
  tabRuntime: Readonly<Record<string, TabRuntimeState>>,
  ids: readonly string[],
): ClosedTab[] {
  return ids.flatMap((id) => {
    const tab = tabs[id];
    if (!tab) return [];
    const record = closedTabFrom(tab, tabRuntime[id]);
    return record ? [record] : [];
  });
}
