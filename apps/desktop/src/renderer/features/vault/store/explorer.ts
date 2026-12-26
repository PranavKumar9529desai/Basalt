import { createSignalStore, type SignalStore } from "@workspace/utils/pure";
import type { FileNode } from "@workspace/ui/components/file-tree";

export type ExplorerGhostNode = FileNode & {
  parentPath?: string;
  parentRelPath?: string;
};

export interface VaultExplorerState {
  selectedIds: Set<string>;
  anchorId: string | null;
  focusedId: string | null;
  cutIds: Set<string>;
  ghostNode: ExplorerGhostNode | null;
  renamingNode: ExplorerGhostNode | null;
  isDeleteConfirmOpen: boolean;
  pendingDeletePaths: string[];
  pendingDeleteName: string;
  isDeleting: boolean;

  setSelection: (ids: Set<string>) => void;
  selectOne: (id: string) => void;
  clearSelection: () => void;
  setAnchorId: (id: string | null) => void;
  setFocusedId: (id: string | null) => void;
  setCutIds: (ids: Set<string>) => void;
  setGhostNode: (node: ExplorerGhostNode | null) => void;
  setRenamingNode: (node: ExplorerGhostNode | null) => void;
  requestDelete: (paths: string[], displayName: string) => void;
  setDeleteConfirmOpen: (open: boolean) => void;
  setIsDeleting: (isDeleting: boolean) => void;
  clearDeleteConfirm: () => void;
  resetExplorer: () => void;
  reset: () => void;
}

export type VaultExplorerStore = SignalStore<VaultExplorerState>;

export function createVaultExplorerStore(): VaultExplorerStore {
  return createSignalStore<VaultExplorerState>((set, get) => ({
    selectedIds: new Set(),
    anchorId: null,
    focusedId: null,
    cutIds: new Set(),
    ghostNode: null,
    renamingNode: null,
    isDeleteConfirmOpen: false,
    pendingDeletePaths: [],
    pendingDeleteName: "",
    isDeleting: false,

    setSelection: (ids) => set({ selectedIds: new Set(ids) }),
    selectOne: (id) =>
      set((state) => ({
        selectedIds:
          state.selectedIds.size === 1 && state.selectedIds.has(id)
            ? state.selectedIds
            : new Set([id]),
        anchorId: id,
        focusedId: id,
      })),
    clearSelection: () => set({ selectedIds: new Set(), anchorId: null }),
    setAnchorId: (anchorId) => set({ anchorId }),
    setFocusedId: (focusedId) => set({ focusedId }),
    setCutIds: (ids) => set({ cutIds: new Set(ids) }),
    setGhostNode: (ghostNode) => set({ ghostNode }),
    setRenamingNode: (renamingNode) => set({ renamingNode }),
    requestDelete: (paths, displayName) =>
      set({
        pendingDeletePaths: paths,
        pendingDeleteName: displayName,
        isDeleteConfirmOpen: paths.length > 0,
      }),
    setDeleteConfirmOpen: (isDeleteConfirmOpen) =>
      set(() =>
        isDeleteConfirmOpen
          ? { isDeleteConfirmOpen }
          : {
              isDeleteConfirmOpen: false,
              pendingDeletePaths: [],
              pendingDeleteName: "",
            },
      ),
    setIsDeleting: (isDeleting) => set({ isDeleting }),
    clearDeleteConfirm: () =>
      set({
        isDeleteConfirmOpen: false,
        pendingDeletePaths: [],
        pendingDeleteName: "",
        isDeleting: false,
      }),
    resetExplorer: () =>
      set({
        selectedIds: new Set(),
        anchorId: null,
        focusedId: null,
        cutIds: new Set(),
        ghostNode: null,
        renamingNode: null,
        isDeleteConfirmOpen: false,
        pendingDeletePaths: [],
        pendingDeleteName: "",
        isDeleting: false,
      }),
    reset: () => get().resetExplorer(),
  }));
}
