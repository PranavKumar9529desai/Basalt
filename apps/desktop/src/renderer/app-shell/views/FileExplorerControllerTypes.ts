/**
 * Shared types for `FileExplorerController`.
 */
import type { EndpointTables } from "@workspace/platform";
import type { LeafMode } from "@workspace/utils/pure";
import type { VaultTreeController } from "../../features/vault/runtime";
import type { FileSortOrder, FlatTreeNode } from "../../features/vault/types";
import type {
  FileExplorerMenuState,
  FileExplorerMenuTargetKind,
} from "./FileExplorerContextMenu";
import type { TreeGhostNode } from "./FileExplorerTree";

export type ExplorerTreeIndex = ReturnType<
  VaultTreeController["getSnapshot"]
>["treeIndex"];

export interface CutItem {
  readonly path: string;
  readonly isFolder: boolean;
}

export interface ExplorerMenuTarget {
  readonly kind: FileExplorerMenuTargetKind;
  readonly node: FlatTreeNode | null;
}

export interface FileExplorerSnapshot {
  readonly treeIndex: ExplorerTreeIndex;
  readonly openFolders: Set<string>;
  readonly selectedIds: Set<string>;
  readonly anchorId: string | null;
  readonly focusedId: string | null;
  readonly cutIds: Set<string>;
  readonly ghostNode: TreeGhostNode | null;
  readonly renamingNode: TreeGhostNode | null;
  readonly menu: FileExplorerMenuState;
  readonly sortOrder: FileSortOrder;
  readonly autoReveal: boolean;
}

export interface FileExplorerControllerOptions {
  readonly vaultPath?: string | null;
  readonly initialOpenFolders?: Iterable<string>;
  readonly initialSortOrder?: FileSortOrder;
  readonly initialAutoReveal?: boolean;
  readonly getEndpoints?: () => EndpointTables | null;
  readonly getActiveNotePath?: () => { path: string; name: string } | null;
  readonly onOpenNode?: (
    node: FlatTreeNode,
    mode: LeafMode,
  ) => void | Promise<unknown>;
  readonly onOpenCreatedNote?: (note: {
    name: string;
    path: string;
    renameOnOpen?: boolean;
    mode?: LeafMode;
    viewType?: string;
  }) => void | Promise<unknown>;
  readonly onCloseActiveNote?: () => void;
  readonly onPathsMoved?: (
    sourcePaths: string[],
    destinationRelPath: string,
  ) => Promise<boolean>;
  readonly onRenameNode?: (
    target: { path: string; name: string; isFolder: boolean },
    newName: string,
  ) => Promise<unknown>;
  readonly onRefreshTree?: () => Promise<void>;
  readonly onRequestDelete?: (
    items: Array<{ path: string; name: string }>,
  ) => void;
  readonly onOpenFoldersChange?: (openFolders: Set<string>) => void;
  readonly onSelectionChange?: (selectedIds: Set<string>) => void;
  readonly onSortOrderChange?: (sortOrder: FileSortOrder) => void;
  readonly onToggleAutoReveal?: (nextValue: boolean) => void;
  readonly isBookmarked?: (path: string) => boolean;
  readonly onToggleBookmark?: (
    path: string,
    type: "file" | "folder",
  ) => void | Promise<void>;
  readonly writeClipboard?: (text: string) => Promise<void>;
}
