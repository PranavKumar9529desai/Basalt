/**
 * Vanilla presentation store for the bookmarks dock (collapsed groups),
 * replacing the retired zustand hook while keeping the compatibility object
 * shape (`getState` / `setState` / `subscribe`) consumed by shell tests and
 * command wiring until #647.
 */
import * as bookmarkService from "./lib/bookmarkService";

interface BookmarksState {
  collapsedGroups: Record<string, boolean>;
  reset: () => void;
  toggleGroupCollapse: (groupId: string) => void;
  collapseAllGroups: (groupIds?: readonly string[]) => void;
  expandAllGroups: () => void;
}

type Listener = (state: BookmarksState, previous: BookmarksState) => void;

const listeners = new Set<Listener>();
let state: BookmarksState;

const getState = (): BookmarksState => state;

const setState = (
  partial:
    | Partial<BookmarksState>
    | ((current: BookmarksState) => Partial<BookmarksState>),
): void => {
  const previous = state;
  const patch = typeof partial === "function" ? partial(previous) : partial;
  if (!patch) return;
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state, previous);
};

const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

state = {
  collapsedGroups: {},

  reset: () => {
    bookmarkService.resetBookmarks();
    setState({ collapsedGroups: {} });
  },

  toggleGroupCollapse: (groupId: string) => {
    setState((current) => ({
      collapsedGroups: {
        ...current.collapsedGroups,
        [groupId]: !current.collapsedGroups[groupId],
      },
    }));
  },

  collapseAllGroups: (groupIds?: readonly string[]) => {
    const ids =
      groupIds ??
      bookmarkService.getAllGroupIds(bookmarkService.getBookmarksSnapshot());
    const collapsed: Record<string, boolean> = {};
    for (const gid of ids) collapsed[gid] = true;
    setState({ collapsedGroups: collapsed });
  },

  expandAllGroups: () => {
    setState({ collapsedGroups: {} });
  },
};

export const useBookmarksStore = { getState, setState, subscribe };
