import { create } from "zustand";
import * as bookmarkService from "./lib/bookmarkService";
import type { BookmarkInput, BookmarkItem } from "./types";

interface BookmarksState {
  items: BookmarkItem[];
  collapsedGroups: Record<string, boolean>;

  reset: () => void;
  toggleGroupCollapse: (groupId: string) => void;
  collapseAllGroups: (groupIds?: readonly string[]) => void;
  expandAllGroups: () => void;
  loadBookmarks: () => Promise<void>;
  addBookmark: (item: BookmarkInput, targetGroupId?: string) => Promise<void>;
  createGroup: (title?: string, parentGroupId?: string) => Promise<string>;
  removeBookmark: (id: string) => Promise<void>;
  renameBookmark: (id: string, title: string) => Promise<void>;
  isPathBookmarked: (path: string) => boolean;
  toggleBookmarkPath: (path: string, type?: "file" | "folder") => Promise<void>;
}

// Presentation state for the bookmarks dock. `items` is the snapshot the
// bookmark service publishes after each pull or mutation; synchronous
// readers (command palette, explorer) read it here, while mutations load
// fresh items in the service.
export const useBookmarksStore = create<BookmarksState>((set) => ({
  items: [],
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
      groupIds ?? bookmarkService.getAllGroupIds(bookmarkService.getBookmarksSnapshot());
    const collapsed: Record<string, boolean> = {};
    for (const gid of ids) collapsed[gid] = true;
    set({ collapsedGroups: collapsed });
  },

  expandAllGroups: () => {
    set({ collapsedGroups: {} });
  },

  loadBookmarks: async () => {
    await bookmarkService.loadBookmarks();
  },

  addBookmark: async (itemData, targetGroupId) => {
    await bookmarkService.addBookmark(itemData, targetGroupId);
  },

  createGroup: async (title, parentGroupId) => {
    return bookmarkService.createGroup(title, parentGroupId);
  },

  removeBookmark: async (id) => {
    await bookmarkService.removeBookmark(id);
  },

  renameBookmark: async (id, title) => {
    await bookmarkService.renameBookmark(id, title);
  },

  isPathBookmarked: (path) => bookmarkService.isPathBookmarked(path),

  toggleBookmarkPath: async (path, type) => {
    await bookmarkService.toggleBookmarkPath(path, type);
  },
}));

bookmarkService.subscribeBookmarks((items) => {
  if (useBookmarksStore.getState().items !== items) {
    useBookmarksStore.setState({ items });
  }
});
