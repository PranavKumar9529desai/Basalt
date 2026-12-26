// Native vault feature surface (no React).
export { VaultTreeIndex } from "./lib/treeIndex";
export { findVaultNode } from "./lib/findNode";
export { decodeBinaryTree } from "./lib/binaryTree";
export { mountBacklinksView } from "./components/BacklinksView.native";
export { mountOutgoingLinksView } from "./components/OutgoingLinksView.native";
export {
  mountIndexingProgressToast,
  type IndexingSnapshotSource,
  type IndexingProgressToastHandle,
} from "./components/IndexingProgressToast.native";
export { mountFileRecoveryModal } from "./components/FileRecoveryModal.native";
export {
  mountCreateVaultDialog,
  type CreateVaultDialogProps,
  type CreateVaultDialogHandle,
} from "./components/CreateVaultDialog.native";
export { mountFileRecoveryColumn } from "./components/FileRecoveryColumn.native";
export { mountFileRecoveryPreview } from "./components/FileRecoveryPreview.native";
export { createFileRecoveryController } from "./hooks/useFileRecoveryController.native";
export { SORT_OPTIONS, type FileSortOrder } from "./types";
export type {
  BacklinkMention,
  BacklinkEntry,
  BootResult,
  CreateNoteResult,
  VaultRegistryEntry,
  DraggedFile,
  FlatTreeNode,
  LinkTarget,
  OutgoingLinkEntry,
  OutgoingSubpathKind,
  OutgoingUnlinkedMatch,
  WorkspaceSnapshot,
} from "./types";
