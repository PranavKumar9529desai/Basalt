export { BacklinksView } from "./components/BacklinksView";
export { OutgoingLinksView } from "./components/OutgoingLinksView";
export { FileTree } from "./components/FileTree";
export { VaultSplash } from "./components/VaultSplash";

export { IndexingProgressToast } from "./components/IndexingProgressToast";

export { 
  useVaultModalStore,
  useIndexingStore,
  useVaultTreeStore,
} from "./store";




export type { VaultRegistryEntry } from "./types";
export type { UseVaultControllerReturn } from "./hooks/useVaultController";
export { useVaultController } from "./hooks/useVaultController";
export type { UseVaultMutationsReturn } from "./hooks/useVaultMutations";
export type { CreateNoteResult } from "./types";
export { useVaultMutations } from "./hooks/useVaultMutations";
export { useVaultTree } from "./hooks/useVaultTree";
export {
  useVaultWorkspace,
  getVaultWorkspace,
  installVaultWorkspace,
  clearVaultWorkspace,
  subscribeVaultWorkspace,
  type VaultWorkspacePort,
} from "./lib/workspacePort";
export { useVaultNode } from "./hooks/useVaultNode";
export { useVaultSwitcher } from "./hooks/useVaultSwitcher";
export { findVaultNode } from "./lib/findNode";
export { decodeBinaryTree } from "./lib/binaryTree";
export { VaultTreeIndex, normalizeLinkKey } from "./lib/treeIndex";
export { refreshVaultTree } from "./lib/refreshTree";


export { copyPathsAs } from "./lib/copyActions";

export {  SORT_OPTIONS } from "./lib/sortTree";
export type {  FileSortOrder } from "./lib/sortTree";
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
