export { BacklinksView } from "./components/BacklinksView";
export { TagsView } from "./components/TagsView";
export { FileTree } from "./components/FileTree";
export { VaultSplash } from "./components/VaultSplash";
export { IndexingProgressToast } from "./components/IndexingProgressToast";
export type { UseVaultControllerReturn } from "./hooks/useVaultController";
export { useVaultController } from "./hooks/useVaultController";
export type { UseVaultMutationsReturn } from "./hooks/useVaultMutations";
export { useVaultMutations } from "./hooks/useVaultMutations";
export {
  findNoteByName,
  findLinkTarget,
  useVaultTree,
} from "./hooks/useVaultTree";
export { copyPathsAs } from "./lib/copyActions";
export type {
  BacklinkEntry,
  BootResult,
  DraggedFile,
  FlatTreeNode,
  LinkTarget,
  LinkTargetType,
} from "./types";
