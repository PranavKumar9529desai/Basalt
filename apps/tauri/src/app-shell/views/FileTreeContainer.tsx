import { use, useEffect, useMemo } from "react";
import { useLoaderData } from "@tanstack/react-router";
import type { FlatTreeNode } from "../../features/vault";
import {
  FileTree,
  filterVisibleTreeNodes,
  sortFlatTree,
} from "../../features/vault";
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
    sortOrder,
    controller,
    mutations,
    selection,
    setTreeNodes,
    treeNodes,
  } = useAppContext();
  const { isDraggingFile, handleFilePointerDown } = useFileDrag();

  // Instant render on un-suspend commit: if context state hasn't committed yet,
  // derive visible nodes directly from the resolved streamed tree to avoid a 1-frame blank flash.
  const effectiveVisibleNodes = useMemo(() => {
    if (visibleNodes.length > 0) return visibleNodes;
    if (streamedTree && streamedTree.length > 0) {
      return filterVisibleTreeNodes(
        sortFlatTree(streamedTree, sortOrder),
        openFolders,
      );
    }
    return visibleNodes;
  }, [visibleNodes, streamedTree, sortOrder, openFolders]);

  // Synchronize stream result into useVaultTree state for subsequent operations.
  useEffect(() => {
    if (streamedTree && streamedTree.length > 0 && treeNodes.length === 0) {
      setTreeNodes(streamedTree);
    }
  }, [streamedTree, treeNodes.length, setTreeNodes]);

  return (
    <>
      <FileTree
        visibleNodes={effectiveVisibleNodes}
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
