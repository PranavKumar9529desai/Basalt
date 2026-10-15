import { create } from "zustand";
import { loadBookmarksFromBackend, saveBookmarksToBackend } from "./lib/persistence";
import type { BookmarkGroupItem, BookmarkItem } from "./types";

interface BookmarksState {
  items: BookmarkItem[];
  isLoading: boolean;
  error: string | null;
  collapsedGroups: Record<string, boolean>;

  loadBookmarks: () => Promise<void>;
  addBookmark: (
    item:
      | { type: "file"; path: string; title?: string }
      | { type: "folder"; path: string; title?: string }
      | { type: "search"; query: string; title?: string }
      | { type: "heading"; path: string; subpath: string; title?: string },
    targetGroupId?: string,
  ) => Promise<void>;
  createGroup: (title?: string, parentGroupId?: string) => Promise<void>;
  removeBookmark: (id: string) => Promise<void>;
  renameBookmark: (id: string, title: string) => Promise<void>;
  toggleGroupCollapse: (groupId: string) => void;
  collapseAllGroups: () => void;
  expandAllGroups: () => void;
  isPathBookmarked: (path: string) => boolean;
  toggleBookmarkPath: (path: string, type?: "file" | "folder") => Promise<void>;
}

function addItemToTree(
  items: BookmarkItem[],
  newItem: BookmarkItem,
  targetGroupId?: string,
): BookmarkItem[] {
  if (!targetGroupId) {
    return [...items, newItem];
  }
  return items.map((item) => {
    if (item.type === "group") {
      if (item.id === targetGroupId) {
        return { ...item, items: [...item.items, newItem] };
      }
      return {
        ...item,
        items: addItemToTree(item.items, newItem, targetGroupId),
      };
    }
    return item;
  });
}

function removeItemFromTree(items: BookmarkItem[], id: string): BookmarkItem[] {
  return items
    .filter((item) => item.id !== id)
    .map((item) => {
      if (item.type === "group") {
        return {
          ...item,
          items: removeItemFromTree(item.items, id),
        };
      }
      return item;
    });
}

function renameItemInTree(
  items: BookmarkItem[],
  id: string,
  title: string,
): BookmarkItem[] {
  return items.map((item) => {
    if (item.id === id) {
      return { ...item, title };
    }
    if (item.type === "group") {
      return {
        ...item,
        items: renameItemInTree(item.items, id, title),
      };
    }
    return item;
  });
}

function checkPathBookmarked(items: BookmarkItem[], path: string): boolean {
  for (const item of items) {
    if (
      (item.type === "file" || item.type === "folder" || item.type === "heading") &&
      (item.path === path || item.path.endsWith(`/${path}`) || path.endsWith(`/${item.path}`))
    ) {
      return true;
    }
    if (item.type === "group" && checkPathBookmarked(item.items, path)) return true;
  }
  return false;
}

function getAllGroupIds(items: BookmarkItem[]): string[] {
  const ids: string[] = [];
  for (const item of items) {
    if (item.type === "group") {
      ids.push(item.id);
      ids.push(...getAllGroupIds(item.items));
    }
  }
  return ids;
}

export const useBookmarksStore = create<BookmarksState>((set, get) => ({
  items: [],
  isLoading: false,
  error: null,
  collapsedGroups: {},

  loadBookmarks: async () => {
    set({ isLoading: true, error: null });
    try {
      const items = await loadBookmarksFromBackend();
      set({ items, isLoading: false, error: null });
    } catch (err) {
      console.error("[bookmarks] error loading bookmarks:", err);
      set({ isLoading: false, error: "Failed to load bookmarks" });
    }
  },

  addBookmark: async (itemData, targetGroupId) => {
    const newItem: BookmarkItem = {
      ...itemData,
      id: `${itemData.type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ctime: Date.now(),
    } as BookmarkItem;

    const nextItems = addItemToTree(get().items, newItem, targetGroupId);
    set({ items: nextItems });
    await saveBookmarksToBackend(nextItems);
  },

  createGroup: async (title = "New Group", parentGroupId) => {
    const newGroup: BookmarkGroupItem = {
      id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: "group",
      title,
      ctime: Date.now(),
      items: [],
    };
    const nextItems = addItemToTree(get().items, newGroup, parentGroupId);
    set({ items: nextItems });
    await saveBookmarksToBackend(nextItems);
  },

  removeBookmark: async (id) => {
    const nextItems = removeItemFromTree(get().items, id);
    set({ items: nextItems });
    await saveBookmarksToBackend(nextItems);
  },

  renameBookmark: async (id, title) => {
    const nextItems = renameItemInTree(get().items, id, title);
    set({ items: nextItems });
    await saveBookmarksToBackend(nextItems);
  },

  toggleGroupCollapse: (groupId) => {
    set((s) => ({
      collapsedGroups: {
        ...s.collapsedGroups,
        [groupId]: !s.collapsedGroups[groupId],
      },
    }));
  },

  collapseAllGroups: () => {
    const groupIds = getAllGroupIds(get().items);
    const collapsed: Record<string, boolean> = {};
    for (const gid of groupIds) {
      collapsed[gid] = true;
    }
    set({ collapsedGroups: collapsed });
  },

  expandAllGroups: () => {
    set({ collapsedGroups: {} });
  },

  isPathBookmarked: (path) => {
    return checkPathBookmarked(get().items, path);
  },

  toggleBookmarkPath: async (path, type = "file") => {
    const store = get();
    if (store.isPathBookmarked(path)) {
      const removeMatching = (items: BookmarkItem[]): BookmarkItem[] =>
        items
          .filter(
            (i) =>
              !(
                (i.type === "file" || i.type === "folder" || i.type === "heading") &&
                (i.path === path || i.path.endsWith(`/${path}`) || path.endsWith(`/${i.path}`))
              ),
          )
          .map((i) =>
            i.type === "group" ? { ...i, items: removeMatching(i.items) } : i,
          );
      const nextItems = removeMatching(store.items);
      set({ items: nextItems });
      await saveBookmarksToBackend(nextItems);
    } else {
      await store.addBookmark({ type, path });
    }
  },
}));

