import type { FileNode } from "@workspace/ui/components/file-tree";
import { basenameWithoutMd } from "@workspace/ui";
import type { FlatTreeNode } from "../types";
import type { UseVaultMutationsReturn } from "../hooks/useVaultMutations";
import type { RenameTarget, VaultNoteController } from "./types";
import { findVaultNode } from "./findNode";

export interface CommitActionsDeps {
  mutations: UseVaultMutationsReturn;
  parseInlineName: (
    raw: string,
    baseParent: string | undefined,
  ) => {
    leaf: string;
    parentPath: string;
    isFolder: boolean;
  } | null;
  resolveRenameName: (
    trimmed: string,
    targetName: string,
    isFolder: boolean,
  ) => string;
  openFolder: (path: string) => void;
  refreshTree: () => Promise<void>;
  editor: VaultNoteController;
  treeNodes: FlatTreeNode[];
  onRenameNode?: (target: RenameTarget, newName: string) => Promise<unknown>;
}

export interface CommitActions {
  handleCommitEdit: (
    node: FileNode & { parentPath?: string },
    newName: string,
  ) => Promise<void>;
  handleCancelEdit: () => void;
  handleCommitRename: (
    node: FileNode & { parentPath?: string },
    newName: string,
  ) => Promise<void>;
  handleCancelRename: () => void;
}

/** Inline create/edit + rename commit flows for the tree's editing row.
 * Commit-edit creates a real note/folder at the parsed path; commit-rename
 * resolves the target from the tree and routes the rename to the caller's
 * orchestrator (`onRenameNode`) so notes vs folders/attachments and open-tab
 * repointing stay cross-feature. */
export function createCommitActions(deps: CommitActionsDeps): CommitActions {
  const {
    mutations,
    parseInlineName,
    resolveRenameName,
    openFolder,
    refreshTree,
    editor,
    treeNodes,
    onRenameNode,
  } = deps;

  const handleCommitEdit = async (
    node: FileNode & { parentPath?: string },
    newName: string,
  ) => {
    mutations.clearGhost();
    const parsed = parseInlineName(newName, node.parentPath);
    if (!parsed) return;
    const { leaf, parentPath, isFolder } = parsed;

    if (isFolder || node.isFolder) {
      const folderPath = await mutations.createFolder(leaf, parentPath);
      if (folderPath) openFolder(folderPath);
      await refreshTree();
    } else {
      const result = await mutations.createNote(
        leaf,
        parentPath || undefined,
      );
      if (result)
        void editor.loadNote({ name: result.name, path: result.path });
      if (parentPath) openFolder(parentPath);
      await refreshTree();
    }
  };

  const handleCancelEdit = () => {
    mutations.clearGhost();
  };

  // Inline rename (context-menu Rename). The editing row lives at the node's
  // own path — no creation, no re-parenting — so the commit is just a
  // same-parent rename routed to the caller's orchestrator (which decides
  // rename_note vs rename_path and repoints open tabs).
  const handleCommitRename = async (
    node: FileNode & { parentPath?: string },
    newName: string,
  ) => {
    const trimmed = newName.trim();
    const target = findVaultNode(node.id, treeNodes);
    if (!target || !trimmed) {
      mutations.clearRename();
      return;
    }
    mutations.clearRename();
    const isFolder = node.isFolder ?? target.kind === "folder";
    if (trimmed === target.name) return;
    const newNameResolved = resolveRenameName(trimmed, target.name, isFolder);
    if (newNameResolved === basenameWithoutMd(target.name)) return;
    void onRenameNode?.(
      { path: target.path, name: target.name, isFolder },
      newNameResolved,
    );
  };

  const handleCancelRename = () => {
    mutations.clearRename();
  };

  return {
    handleCommitEdit,
    handleCancelEdit,
    handleCommitRename,
    handleCancelRename,
  };
}
