import { createSignalStore, type SignalStore } from "@workspace/utils/pure";

export interface BookmarksCollapsedState {
  collapsedGroups: Record<string, boolean>;
  toggleGroupCollapse: (groupId: string) => void;
  collapseAllGroups: (groupIds?: readonly string[]) => void;
  expandAllGroups: () => void;
  resetCollapsedGroups: () => void;
}

export type BookmarksCollapsedStore = SignalStore<BookmarksCollapsedState>;

export function createBookmarksCollapsedStore(
  getGroupIds: () => string[],
): BookmarksCollapsedStore {
  return createSignalStore<BookmarksCollapsedState>((set) => ({
    collapsedGroups: {},
    toggleGroupCollapse: (groupId) => {
      set((current) => ({
        collapsedGroups: {
          ...current.collapsedGroups,
          [groupId]: !current.collapsedGroups[groupId],
        },
      }));
    },
    collapseAllGroups: (groupIds) => {
      const ids = groupIds ?? getGroupIds();
      const collapsed: Record<string, boolean> = {};
      for (const gid of ids) collapsed[gid] = true;
      set({ collapsedGroups: collapsed });
    },
    expandAllGroups: () => set({ collapsedGroups: {} }),
    resetCollapsedGroups: () => set({ collapsedGroups: {} }),
  }));
}
