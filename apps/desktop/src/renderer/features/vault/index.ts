import { lazy } from "react";

export const BacklinksView = lazy(() =>
  import("./components/BacklinksView").then((m) => ({
    default: m.BacklinksView,
  })),
);
export const OutgoingLinksView = lazy(() =>
  import("./components/OutgoingLinksView").then((m) => ({
    default: m.OutgoingLinksView,
  })),
);
export const FileTree = lazy(() =>
  import("./components/FileTree").then((m) => ({ default: m.FileTree })),
);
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
import {
  VaultTreeIndex as VaultTreeIndexClass,
  createLinkKeyRules,
  resolveCreationTarget,
  setLinkKeyRules,
} from "./lib/treeIndex";

export const VaultTreeIndex = Object.assign(VaultTreeIndexClass, {
  createLinkKeyRules,
  resolveCreationTarget,
  setLinkKeyRules,
});
export type VaultTreeIndex = VaultTreeIndexClass;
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
