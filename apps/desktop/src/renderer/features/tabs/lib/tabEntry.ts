import { isFolderUri } from "@workspace/utils";
import { viewRegistry, viewStateRegistry } from "@workspace/views";
import { emitOutgoingFileViewState } from "./viewStateExit";
import type {
  LeafViewState,
  MarkdownTabViewState,
  NavigationHistoryEntry,
  NoteViewMode,
  OpenableTabInput,
  TabId,
  TabModel,
  TabRuntimeState,
} from "../types";
import { DEFAULT_TAB_RUNTIME } from "./tabRuntime";
import { label, newTabId } from "./ids";

export const HISTORY_LIMIT = 20;

/**
 * The view for an open. Entry routing (`openNote` → `routeEntry`) supplies
 * one; a direct store open with no explicit view and no registry claim throws
 * instead of defaulting to markdown.
 */
function requiredViewType(note: OpenableTabInput): string {
  if (note.viewType) return note.viewType;
  if (isFolderUri(note.path)) return "folder";
  const viewType = viewRegistry.viewTypeForPath(note.path);
  if (!viewType) {
    throw new Error(`No view claims ${note.path}; open it through openNote`);
  }
  return viewType;
}

function titleFor(note: OpenableTabInput): string {
  return note.title ?? label(note.path);
}

function markdownModeOf(state?: LeafViewState): NoteViewMode | undefined {
  if (state?.type !== "markdown") return undefined;
  return (state as MarkdownTabViewState).mode;
}

function viewModeFor(
  input: OpenableTabInput,
  previous: TabModel | undefined,
  samePath: boolean,
): "edit" | "reading" {
  return (
    markdownModeOf(input.viewState) ??
    (samePath ? previous?.viewMode : undefined) ??
    "edit"
  );
}

export function historyEntryFor(
  input: OpenableTabInput,
  timestamp: number,
  previous: TabModel | undefined,
  samePath: boolean,
): NavigationHistoryEntry {
  return {
    path: input.path,
    title: titleFor(input),
    viewType: requiredViewType(input),
    viewMode: viewModeFor(input, previous, samePath),
    line: input.line,
    subpath: input.subpath,
    timestamp,
  };
}

function historyTruncated(
  history: NavigationHistoryEntry[],
  index: number,
): { history: NavigationHistoryEntry[]; index: number } {
  if (history.length <= HISTORY_LIMIT) return { history, index };
  const drop = history.length - HISTORY_LIMIT;
  return {
    history: history.slice(drop),
    index: Math.max(0, index - drop),
  };
}

function docEpochFor(
  tab: TabModel,
  runtime: TabRuntimeState | undefined,
  nextPath: string,
): number {
  const current = runtime?.docEpoch ?? 0;
  return nextPath === tab.path ? current : current + 1;
}

/** Narrow a harvested value to a typed leaf view state. */
export function asViewState(value: unknown): LeafViewState | undefined {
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

function harvestViewState(tabId: TabId): LeafViewState | undefined {
  return asViewState(viewStateRegistry.harvest(tabId));
}

/**
 * Snapshot the live view state of a tab that is about to lose the active slot
 * of its pane so its viewport/camera survives unmounting.
 */
export function captureDeactivatedTabViewState(
  tabs: Record<TabId, TabModel>,
  outgoingTabId: TabId | null | undefined,
  incomingTabId?: TabId | null,
): Record<TabId, TabModel> {
  if (!outgoingTabId || outgoingTabId === incomingTabId) return tabs;
  const outgoing = tabs[outgoingTabId];
  if (!outgoing) return tabs;
  const harvested = harvestViewState(outgoingTabId);
  if (!harvested) return tabs;
  emitOutgoingFileViewState(outgoing.path, harvested);
  return {
    ...tabs,
    [outgoingTabId]: { ...outgoing, viewState: harvested },
  };
}

export interface TabTransitionResult {
  model: TabModel;
  runtime: TabRuntimeState;
}

/**
 * Repoint a tab to the entry of a new open in one transition.
 *
 * The outgoing document's view state is captured into the history entry that
 * names it, so back/forward replays the right scroll/selection instead of the
 * incoming document's state. Path-independent transient fields (line, subpath,
 * focus, rename) are replaced rather than inherited.
 */
export function repointedTab(
  tab: TabModel,
  runtime: TabRuntimeState | undefined,
  entry: NavigationHistoryEntry,
  input: OpenableTabInput,
  timestamp: number,
): TabTransitionResult {
  const baseRuntime = runtime ?? DEFAULT_TAB_RUNTIME;
  const outgoingViewState = harvestViewState(tab.id) ?? tab.viewState;
  emitOutgoingFileViewState(tab.path, outgoingViewState);
  const history = tab.history ? [...tab.history] : [];
  const currentIndex = tab.historyIndex ?? Math.max(0, history.length - 1);
  if (history[currentIndex]) {
    history[currentIndex] = {
      ...history[currentIndex],
      viewState: outgoingViewState,
    };
  }
  const samePath = entry.path === tab.path;
  const next = [
    ...history.slice(0, currentIndex + 1),
    { ...entry, viewMode: viewModeFor(input, tab, samePath), timestamp },
  ];
  const trimmed = historyTruncated(next, next.length - 1);
  return {
    model: {
      ...tab,
      path: entry.path,
      title: entry.title,
      viewType: entry.viewType,
      viewMode: viewModeFor(input, tab, samePath),
      viewState: input.viewState ?? entry.viewState,
      history: trimmed.history,
      historyIndex: trimmed.index,
    },
    runtime: {
      ...baseRuntime,
      isDirty: input.isDirty ?? (samePath ? baseRuntime.isDirty : false),
      isDeferred: false,
      docEpoch: docEpochFor(tab, baseRuntime, entry.path),
      lastAccessedAt: timestamp,
      line: entry.line,
      subpath: entry.subpath,
      focusOnOpen: input.focusOnOpen,
      renameOnOpen: input.renameOnOpen,
    },
  };
}

/** Apply an existing history entry (back/forward) without pushing a new one. */
export function appliedHistoryEntry(
  tab: TabModel,
  runtime: TabRuntimeState | undefined,
  index: number,
  timestamp: number,
): TabTransitionResult {
  const baseRuntime = runtime ?? DEFAULT_TAB_RUNTIME;
  const history = tab.history;
  const entry = history?.[index];
  if (!history || !entry) return { model: tab, runtime: baseRuntime };
  const outgoingViewState = harvestViewState(tab.id) ?? tab.viewState;
  emitOutgoingFileViewState(tab.path, outgoingViewState);
  const currentIndex = tab.historyIndex ?? Math.max(0, history.length - 1);
  const outgoing = [...history];
  if (outgoing[currentIndex]) {
    outgoing[currentIndex] = {
      ...outgoing[currentIndex],
      viewState: outgoingViewState,
    };
  }
  const samePath = entry.path === tab.path;
  const trimmed = historyTruncated(outgoing, index);
  return {
    model: {
      ...tab,
      path: entry.path,
      title: entry.title,
      viewType: entry.viewType,
      viewMode: entry.viewMode ?? (samePath ? tab.viewMode : "edit"),
      viewState: entry.viewState,
      history: trimmed.history,
      historyIndex: trimmed.index,
    },
    runtime: {
      ...baseRuntime,
      isDirty: samePath ? baseRuntime.isDirty : false,
      isDeferred: false,
      docEpoch: docEpochFor(tab, baseRuntime, entry.path),
      lastAccessedAt: timestamp,
      line: entry.line,
      subpath: entry.subpath,
      focusOnOpen: undefined,
      renameOnOpen: undefined,
    },
  };
}

export function newTabModel(
  id: TabId,
  input: OpenableTabInput,
  timestamp: number,
): TabTransitionResult {
  const entry = historyEntryFor(input, timestamp, undefined, false);
  return {
    model: {
      id,
      path: input.path,
      title: titleFor(input),
      viewType: entry.viewType,
      viewMode: entry.viewMode ?? "edit",
      isPinned: false,
      createdAt: timestamp,
      history: [entry],
      historyIndex: 0,
      viewState: input.viewState,
    },
    runtime: {
      isDirty: input.isDirty ?? false,
      isDeferred: false,
      docEpoch: 0,
      lastAccessedAt: timestamp,
      line: input.line,
      subpath: input.subpath,
      focusOnOpen: input.focusOnOpen,
      renameOnOpen: input.renameOnOpen,
    },
  };
}

/** Split duplicates the active view into a fresh tab: same path, new id,
 * clean buffer, and an independent history cursor. */
export function cloneTabForSplit(sourceTab: TabModel): TabTransitionResult {
  const cloneId = newTabId();
  const timestamp = Date.now();
  return {
    model: {
      ...sourceTab,
      id: cloneId,
      isPinned: false,
      createdAt: timestamp,
      history: sourceTab.history
        ? sourceTab.history.map((entry) => ({ ...entry }))
        : [
            {
              path: sourceTab.path,
              title: sourceTab.title,
              viewType: sourceTab.viewType,
              viewMode: sourceTab.viewMode ?? "edit",
              timestamp,
            },
          ],
      historyIndex: sourceTab.historyIndex ?? 0,
    },
    runtime: {
      isDirty: false,
      isDeferred: false,
      docEpoch: 0,
      lastAccessedAt: timestamp,
      line: undefined,
      subpath: undefined,
      focusOnOpen: undefined,
      renameOnOpen: undefined,
    },
  };
}
