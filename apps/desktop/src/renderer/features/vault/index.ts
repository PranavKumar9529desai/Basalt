export { BacklinksView } from "./components/BacklinksView";
export { TagsView } from "./components/TagsView";
export { FileTree } from "./components/FileTree";
export { VaultSplash } from "./components/VaultSplash";
export { CreateVaultDialog } from "./components/CreateVaultDialog";
export { IndexingProgressToast } from "./components/IndexingProgressToast";
export { FileRecoveryModal } from "./components/FileRecoveryModal";
export {
  useVaultModalStore,
  useIndexingStore,
  useVaultTreeStore,
  type IndexingState,
  type VaultTreeState,
} from "./store";
export { VaultSwitcherModal } from "./components/VaultSwitcherModal";
export { useIndexingProgress } from "./hooks/useIndexingProgress";
export { useFileRecovery } from "./hooks/useFileRecovery";
export { useVaultSwitcher } from "./hooks/useVaultSwitcher";
export type { VaultRegistryEntry } from "./types";
export type { UseVaultControllerReturn } from "./hooks/useVaultController";
export { useVaultController } from "./hooks/useVaultController";
export type { UseVaultMutationsReturn } from "./hooks/useVaultMutations";
export type { CreateNoteResult } from "./types";
export { useVaultMutations } from "./hooks/useVaultMutations";
export { useVaultTree } from "./hooks/useVaultTree";
export { useVaultUiStore, type VaultUiState } from "./lib/vaultUiStore";
export { useVaultNode } from "./hooks/useVaultNode";
export { findVaultNode } from "./lib/findNode";
export { decodeBinaryTree } from "./lib/binaryTree";
export { VaultTreeIndex } from "./lib/treeIndex";
export { refreshVaultTree } from "./lib/refreshTree";
export type { VaultSelectionApi } from "./hooks/useVaultSelection";
export { findLinkTarget } from "./lib/links";
export { copyPathsAs } from "./lib/copyActions";
export { filterVisibleTreeNodes } from "./lib/visibleNodes";
export { sortFlatTree, SORT_OPTIONS } from "./lib/sortTree";
export type { FileSortOrder, SortOption } from "./lib/sortTree";
export type {
  BacklinkMention,
  BacklinkEntry,
  BootResult,
  DraggedFile,
  FlatTreeNode,
  LinkTarget,
  LinkTargetType,
  WorkspaceSnapshot,
} from "./types";
