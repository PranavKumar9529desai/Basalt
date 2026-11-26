import type { LeafViewState, NoteViewMode, TabModel } from "../types";
import { isEmptyTab } from "./emptyTab";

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

function asViewState(value: unknown): LeafViewState | undefined {
  if (
    value &&
    typeof value === "object" &&
    "type" in value &&
    typeof value.type === "string"
  ) {
    return value as LeafViewState;
  }
  return undefined;
}

export function closedTabFrom(
  tab: TabModel,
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
    ...(tab.line !== undefined ? { line: tab.line } : {}),
    ...(tab.subpath !== undefined ? { subpath: tab.subpath } : {}),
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
  ids: readonly string[],
): ClosedTab[] {
  return ids.flatMap((id) => {
    const tab = tabs[id];
    const record = tab ? closedTabFrom(tab) : null;
    return record ? [record] : [];
  });
}
