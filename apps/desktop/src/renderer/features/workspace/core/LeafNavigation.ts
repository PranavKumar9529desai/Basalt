import {
  isBasePath,
  isCalendarPath,
  isCanvasPath,
  isDrawingPath,
  isFolderUri,
  isKanbanPath,
  isMarkdownPath,
  isObjectRecord,
} from "@workspace/utils";

/** One persisted/serialized stop in a leaf's back/forward stack. */
export interface LeafHistoryEntry {
  viewType: string;
  path?: string;
  title?: string;
  viewMode?: "edit" | "reading";
  viewState?: unknown;
}

export interface LeafHistorySnapshot<T = LeafHistoryEntry> {
  entries: T[];
  index: number;
}

/** Back/forward entries retained per leaf; only this window is persisted. */
export const LEAF_HISTORY_LIMIT = 20;

let docEpochSeq = 0;

/** Monotonic document-navigation epoch so EditorController distinguishes navigation from rename. */
export function nextDocEpoch(): number {
  docEpochSeq += 1;
  return docEpochSeq;
}

export function cloneLeafHistoryEntry(
  entry: LeafHistoryEntry,
): LeafHistoryEntry {
  try {
    return JSON.parse(JSON.stringify(entry)) as LeafHistoryEntry;
  } catch {
    return { ...entry };
  }
}

/** One history stop from the persistent subset of a live leaf state. */
export function historyEntryFromState(
  viewType: string,
  state: Record<string, unknown>,
): LeafHistoryEntry {
  const entry: LeafHistoryEntry = { viewType };
  if (typeof state.path === "string" && state.path.length > 0) {
    entry.path = state.path;
  }
  if (typeof state.title === "string" && state.title.length > 0) {
    entry.title = state.title;
  }
  if (state.viewMode === "edit" || state.viewMode === "reading") {
    entry.viewMode = state.viewMode;
  }
  if (state.viewState !== undefined) entry.viewState = state.viewState;
  return entry;
}

/** Clean leaf state for a history stop — transient fields stay out of history. */
export function stateFromHistoryEntry(
  entry: LeafHistoryEntry,
): Record<string, unknown> {
  const cloned = cloneLeafHistoryEntry(entry);
  const state: Record<string, unknown> = {};
  if (cloned.path !== undefined) state.path = cloned.path;
  if (cloned.title !== undefined) state.title = cloned.title;
  if (cloned.viewMode !== undefined) state.viewMode = cloned.viewMode;
  if (cloned.viewState !== undefined) state.viewState = cloned.viewState;
  return state;
}

function inferViewType(
  path: string | undefined,
  fallbackViewType: string,
): string {
  if (!path) return fallbackViewType;
  if (isFolderUri(path)) return "folder";
  if (path.startsWith("view://")) {
    return path.slice("view://".length) || fallbackViewType;
  }
  if (isDrawingPath(path)) return "drawing";
  if (isKanbanPath(path)) return "kanban";
  if (isCalendarPath(path)) return "calendar";
  if (isCanvasPath(path)) return "canvas";
  if (isBasePath(path)) return "base";
  if (isMarkdownPath(path)) return "markdown";
  return fallbackViewType;
}

/** Upgrade one persisted entry (including legacy flat state snapshots). */
export function normalizeHistoryEntry(
  value: unknown,
  fallbackViewType: string,
): LeafHistoryEntry | null {
  if (!isObjectRecord(value)) return null;
  const path =
    typeof value.path === "string" && value.path.length > 0
      ? value.path
      : undefined;
  const title =
    typeof value.title === "string" && value.title.length > 0
      ? value.title
      : undefined;
  const rawViewType =
    typeof value.viewType === "string" && value.viewType.length > 0
      ? value.viewType
      : undefined;
  if (!rawViewType && path === undefined && title === undefined) {
    const hasPersistentPayload =
      value.viewMode !== undefined || value.viewState !== undefined;
    return hasPersistentPayload
      ? null
      : cloneLeafHistoryEntry({ viewType: "empty" });
  }
  const entry: LeafHistoryEntry = {
    viewType: rawViewType ?? inferViewType(path, fallbackViewType),
  };
  if (path !== undefined) entry.path = path;
  if (title !== undefined) entry.title = title;
  if (value.viewMode === "edit" || value.viewMode === "reading") {
    entry.viewMode = value.viewMode;
  }
  if (value.viewState !== undefined) entry.viewState = value.viewState;
  return cloneLeafHistoryEntry(entry);
}

function sameViewState(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** True when two normalized entries describe the same navigation stop. */
export function historyEntriesEqual(
  a: LeafHistoryEntry,
  b: LeafHistoryEntry,
): boolean {
  return (
    a.viewType === b.viewType &&
    a.path === b.path &&
    a.title === b.title &&
    a.viewMode === b.viewMode &&
    sameViewState(a.viewState, b.viewState)
  );
}

/** The bounded window around `index` kept in memory and on disk. */
export function leafHistoryWindow<T>(
  entries: readonly T[],
  index: number,
): LeafHistorySnapshot<T> {
  const list = [...entries];
  if (list.length === 0) return { entries: list, index: -1 };
  const safeIndex =
    Number.isFinite(index) && index >= 0
      ? Math.min(Math.floor(index), list.length - 1)
      : list.length - 1;
  if (list.length <= LEAF_HISTORY_LIMIT) {
    return { entries: list, index: safeIndex };
  }
  const start = Math.min(
    Math.max(safeIndex - Math.floor(LEAF_HISTORY_LIMIT / 2), 0),
    list.length - LEAF_HISTORY_LIMIT,
  );
  return {
    entries: list.slice(start, start + LEAF_HISTORY_LIMIT),
    index: safeIndex - start,
  };
}
