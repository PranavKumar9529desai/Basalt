export { BacklinksView } from "./components/BacklinksView";
export { OutgoingLinksView } from "./components/OutgoingLinksView";
export { FileTree } from "./components/FileTree";
export { VaultSplash } from "./components/VaultSplash";

export { IndexingProgressToast } from "./components/IndexingProgressToast";
export {
  useIndexingSnapshot,
  type IndexingSnapshotSource,
} from "./hooks/useIndexingSnapshot";

// TEMPORARY (until T14): pre-existing tree/modal/explorer store compatibility
// exports. Runtime API lives only in `./runtime`.
export {
  setActiveVaultSortOrder,
  useVaultModalStore,
  useVaultTreeStore,
} from "./store";
export { useVaultExplorerStore } from "./store/explorer";




export type { VaultRegistryEntry } from "./types";
export type { UseVaultControllerReturn } from "./hooks/useVaultController";
export { useVaultController } from "./hooks/useVaultController";
export type { UseVaultMutationsReturn } from "./hooks/useVaultMutations";
export type { CreateNoteResult } from "./types";
export { useVaultMutations } from "./hooks/useVaultMutations";
export { useVaultTree } from "./hooks/useVaultTree";
export { useVaultNode } from "./hooks/useVaultNode";
export { useVaultSwitcher } from "./hooks/useVaultSwitcher";
export { findVaultNode } from "./lib/findNode";
export { decodeBinaryTree } from "./lib/binaryTree";
export { VaultTreeIndex } from "./lib/treeIndex";
export { refreshVaultTree } from "./lib/refreshTree";


export { copyPathsAs } from "./lib/copyActions";

export { SORT_OPTIONS, type FileSortOrder } from "./types";
export type { 
  BacklinkMention,
  BacklinkEntry,
  BootResult,
  DraggedFile,
  FlatTreeNode,
  LinkTarget,
  OutgoingLinkEntry,
  OutgoingSubpathKind,
  OutgoingUnlinkedMatch,
  WorkspaceSnapshot,
} from "./types";
