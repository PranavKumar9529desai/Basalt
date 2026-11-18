import { use, useCallback } from "react";
import { useLoaderData } from "@tanstack/react-router";
import type { FlatTreeNode } from "../../features/vault";
import { FileTree } from "../../features/vault";
import { useVaultTree, useVaultWorkspace } from "../../shared";
import { FileDragGhost, useFileDrag } from "../../shared/file-dnd";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../../features/editor";

export function FileTreeContainer() {
  const data = useLoaderData({ strict: false }) as
    | { treePromise?: Promise<FlatTreeNode[]> }
    | undefined;

  if (data?.treePromise) {
    use(data.treePromise);
  }

  const { visibleNodes, openFolders } = useVaultTree();
  const controller = useVaultWorkspace((s) => s?.controller);
  const mutations = useVaultWorkspace((s) => s?.mutations);
  const selectedIds = useVaultWorkspace((s) => s?.selection.selectedIds);
  const { isDraggingFile, handleFilePointerDown } = useFileDrag();
  const handleDragStart = useCallback(
    (node: FlatTreeNode, e: React.PointerEvent) => {
      if (node.kind !== "folder" && node.path && isMarkdownPath(node.path)) {
        void prefetchNote(node.path).catch(() => {});
      }
      handleFilePointerDown(node, e);
    },
    [handleFilePointerDown],
  );
  if (!controller || !mutations || !selectedIds) return null;
  return (
    <>
      <FileTree
        visibleNodes={visibleNodes}
        openFolders={openFolders}
        selectedIds={selectedIds}
        cutIds={controller.cutIds}
        onFileClick={controller.onTreeFileClick}
        onFileAuxClick={controller.onTreeFileAuxClick}
        onFolderToggle={controller.onTreeFolderToggle}
        onContextMenu={controller.onTreeContextMenu}
        onBackgroundContextMenu={controller.onTreeBackgroundContextMenu}
        ghostNode={mutations.ghostNode}
        onCommitEdit={controller.handleCommitEdit}
        onCancelEdit={controller.handleCancelEdit}
        renamingNode={mutations.renamingNode}
        onCommitRename={controller.handleCommitRename}
        onCancelRename={controller.handleCancelRename}
        onDragStart={handleDragStart}
      />
      {isDraggingFile && <FileDragGhost />}
    </>
  );
}
