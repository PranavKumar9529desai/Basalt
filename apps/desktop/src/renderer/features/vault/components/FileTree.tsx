import {
  type FileNode,
  FileTree as FileTreeUI,
} from "@workspace/ui/components/file-tree";
import { stemOf } from "@workspace/ui";
import { useMemo } from "react";
import type { FlatTreeNode } from "../types";

export interface FileTreeProps {
  visibleNodes: FlatTreeNode[];
  openFolders: Set<string>;
  selectedIds?: Set<string>;
  cutIds?: Set<string>;
  onFileClick: (node: FlatTreeNode, e: React.UIEvent) => void;
  onFileAuxClick?: (node: FlatTreeNode, e: React.MouseEvent) => void;
  onFolderToggle: (node: FlatTreeNode, e: React.UIEvent) => void;
  onContextMenu?: (node: FlatTreeNode, e: React.MouseEvent) => void;
  onBackgroundContextMenu?: (e: React.MouseEvent) => void;
  /** Ghost node for inline creation (rendered under the correct parent). */
  ghostNode?: (FileNode & { parentRelPath?: string }) | null;
  /** Called when the user commits an inline edit (Enter/blur). */
  onCommitEdit?: (node: FileNode, newName: string) => void;
  /** Called when the user cancels an inline edit (Escape). */
  onCancelEdit?: (node: FileNode) => void;
  /** Node currently in inline rename mode — rendered as an editing row in
   *  place (stem shown for notes; folders keep their name). */
  renamingNode?: (FileNode & { path?: string }) | null;
  /** Called when the user commits an inline rename (Enter/blur). */
  onCommitRename?: (node: FileNode, newName: string) => void;
  /** Called when the user cancels an inline rename (Escape / empty commit). */
  onCancelRename?: (node: FileNode) => void;
  /** Called on primary pointerdown over a file row. The caller decides whether
   *  the press becomes a drag (threshold) or stays a click. */
  onDragStart?: (node: FlatTreeNode, e: React.PointerEvent) => void;
}

/**
 * The vault sidebar file tree.
 *
 * Receives a pre-sorted, pre-annotated flat array from Rust (via
 * `useVaultTree`). Converts it into the dumb `FileNode` format
 * expected by the virtualized `@workspace/ui/components/file-tree`.
 */
export function FileTree({
  visibleNodes,
  openFolders,
  selectedIds,
  cutIds,
  onFileClick,
  onFileAuxClick,
  onFolderToggle,
  onContextMenu,
  onBackgroundContextMenu,
  ghostNode,
  onCommitEdit,
  onCancelEdit,
  renamingNode,
  onCommitRename,
  onCancelRename,
  onDragStart,
}: FileTreeProps) {
  // Insert the ghost node directly under its intended parent (if any)
  const effectiveNodes = useMemo(() => {
    if (!ghostNode) return visibleNodes;
    const list = [...visibleNodes];
    const parentRel = ghostNode.parentRelPath ?? "";
    let insertAt = 0;

    if (parentRel) {
      const parentIndex = visibleNodes.findIndex(
        (n) => n.path === parentRel,
      );
      insertAt = parentIndex === -1 ? list.length : parentIndex + 1;
    } else {
      // Find last root item with a fast reverse loop
      let lastRootIndex = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].depth === 0) {
          lastRootIndex = i;
          break;
        }
      }
      insertAt = lastRootIndex !== -1 ? lastRootIndex + 1 : 0;
    }

    list.splice(insertAt, 0, ghostNode as unknown as FlatTreeNode);
    return list;
  }, [visibleNodes, ghostNode]);

  // Route inline edits by which node is editing: the ghost node commits
  // through the creation flow, the renaming node through the rename flow.
  const handleCommit = (node: FlatTreeNode, newName: string) => {
    if (renamingNode && (node.path === renamingNode.id || node.path === renamingNode.path)) {
      onCommitRename?.(node as unknown as FileNode, newName);
    } else {
      onCommitEdit?.(node as unknown as FileNode, newName);
    }
  };

  const handleCancel = (node: FlatTreeNode) => {
    if (renamingNode && (node.path === renamingNode.id || node.path === renamingNode.path)) {
      onCancelRename?.(node as unknown as FileNode);
    } else {
      onCancelEdit?.(node as unknown as FileNode);
    }
  };

  const renamingId = renamingNode?.id ?? renamingNode?.path ?? null;
  const renamingName = renamingNode
    ? renamingNode.isFolder
      ? renamingNode.name
      : stemOf(renamingNode.name)
    : null;

  return (
    <FileTreeUI
      nodes={effectiveNodes}
      selectedIds={selectedIds}
      openFolders={openFolders}
      cutIds={cutIds}
      renamingId={renamingId}
      renamingName={renamingName}
      onSelect={onFileClick}
      onAuxClick={onFileAuxClick}
      onToggleExpand={onFolderToggle}
      onContextMenu={onContextMenu}
      onBackgroundContextMenu={onBackgroundContextMenu}
      onCommitEdit={handleCommit}
      onCancelEdit={handleCancel}
      onDragStart={onDragStart}
    />
  );
}
