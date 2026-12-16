import { create } from "zustand";
import * as bookmarkService from "./lib/bookmarkService";

interface BookmarksState {
  collapsedGroups: Record<string, boolean>;

  reset: () => void;
  toggleGroupCollapse: (groupId: string) => void;
  collapseAllGroups: (groupIds?: readonly string[]) => void;
  expandAllGroups: () => void;
}

/** UI-only presentation state for the bookmarks dock (collapsed groups). */
export const useBookmarksStore = create<BookmarksState>((set) => ({
  collapsedGroups: {},

  reset: () => {
    bookmarkService.resetBookmarks();
    set({ collapsedGroups: {} });
  },

  toggleGroupCollapse: (groupId) => {
    set((s) => ({
      collapsedGroups: {
        ...s.collapsedGroups,
        [groupId]: !s.collapsedGroups[groupId],
      },
    }));
  },

  collapseAllGroups: (groupIds) => {
    const ids =
      groupIds ??
      bookmarkService.getAllGroupIds(bookmarkService.getBookmarksSnapshot());
    const collapsed: Record<string, boolean> = {};
    for (const gid of ids) collapsed[gid] = true;
    set({ collapsedGroups: collapsed });
  },

  expandAllGroups: () => {
    set({ collapsedGroups: {} });
  },
}));
