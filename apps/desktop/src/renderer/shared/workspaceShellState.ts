/**
 * The workspace state the shell assembles for its own chrome and for the
 * view-service adapters.
 *
 * This replaces the old `AppContextValue`: same fields, but now an explicit
 * type with an obvious owner (the shell) instead of the return value of a
 * provider hook. Views do NOT consume it — they read stores directly or use
 * `shared/workspaceActions`.
 */
import type { OpenNoteOptions, RenameResult } from "@workspace/views";
import type { BacklinkEntry, FlatTreeNode } from "../features/vault";
import type { UseVaultControllerReturn } from "../features/vault";
import type { UseVaultMutationsReturn } from "../features/vault";
import type { TabModel } from "../features/tabs";
import type { LinkTarget } from "../features/vault";
import type { FileSortOrder } from "../features/vault";

export interface WorkspaceShellState {
  vaultPath: string;

  // Vault tree
  treeNodes: FlatTreeNode[];
  visibleNodes: FlatTreeNode[];
  openFolders: Set<string>;
  sortOrder: FileSortOrder;
  setSortOrder: (order: FileSortOrder) => void;
  setTreeNodes: (nodes: FlatTreeNode[]) => void;
  toggleFolder: (relPath: string) => void;
  openFolder: (relPath: string) => void;
  expandAll: () => void;
  collapseAll: () => void;
  refreshTree: () => Promise<void>;

  // Vault controller + mutations
  controller: UseVaultControllerReturn;
  mutations: UseVaultMutationsReturn;
  contextMenu: UseVaultControllerReturn["contextMenu"];
  selection: UseVaultControllerReturn["selection"];
  handleConfirmDeleteWithTabs: () => Promise<void>;
  renameNote: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  renameNode: (
    target: { path: string; name: string; isFolder: boolean },
    newName: string,
  ) => Promise<RenameResult>;

  // Active note
  activeNote: { path: string; name: string } | null;
  activeNoteBacklinks: BacklinkEntry[];
  activeNoteTab: TabModel | null;

  // Navigation
  findLinkTarget: (name: string) => LinkTarget | undefined;
  revealFolder: (relPath: string) => void;
  openNote: (
    path: string,
    lineOrOptions?: number | OpenNoteOptions,
  ) => Promise<string | null>;
  createNoteFromQuery: (name: string) => Promise<boolean>;
}
