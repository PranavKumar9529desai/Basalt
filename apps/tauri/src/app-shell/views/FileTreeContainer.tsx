import { use, useEffect } from "react";
import { useLoaderData } from "@tanstack/react-router";
import type { FlatTreeNode } from "../../features/vault";
import { FileTree } from "../../features/vault";
import { useAppContext } from "../../shared";
import { FileDragGhost, useFileDrag } from "../../shared/file-dnd";

export function FileTreeContainer() {
  const data = useLoaderData({ strict: false }) as
    | { treePromise?: Promise<FlatTreeNode[]> }
    | undefined;

  const streamedTree = data?.treePromise ? use(data.treePromise) : null;
  const {
    visibleNodes,
    openFolders,
    controller,
    mutations,
    selection,
    setTreeNodes,
    treeNodes,
  } = useAppContext();
  const { isDraggingFile, handleFilePointerDown } = useFileDrag();

  // Once streaming seed resolves, populate the tree state if not already set.
  useEffect(() => {
    if (streamedTree && streamedTree.length > 0 && treeNodes.length === 0) {
      setTreeNodes(streamedTree);
    }
  }, [streamedTree, treeNodes.length, setTreeNodes]);

  return (
    <>
      <FileTree
        visibleNodes={visibleNodes}
        openFolders={openFolders}
        selectedIds={selection.selectedIds}
        cutIds={controller.cutIds}
        onFileClick={controller.onTreeFileClick}
        onFolderToggle={controller.onTreeFolderToggle}
        onContextMenu={controller.onTreeContextMenu}
        onBackgroundContextMenu={controller.onTreeBackgroundContextMenu}
        ghostNode={mutations.ghostNode}
        onCommitEdit={controller.handleCommitEdit}
        onCancelEdit={controller.handleCancelEdit}
        renamingNode={mutations.renamingNode}
        onCommitRename={controller.handleCommitRename}
        onCancelRename={controller.handleCancelRename}
        onDragStart={handleFilePointerDown}
      />
      {isDraggingFile && <FileDragGhost />}
    </>
  );
}
