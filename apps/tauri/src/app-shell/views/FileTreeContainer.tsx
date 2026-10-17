import { use } from "react";
import { useLoaderData } from "@tanstack/react-router";
import type { FlatTreeNode } from "../../features/vault";
import { FileTree } from "../../features/vault";
import { useAppContext } from "../../shared";
import { FileDragGhost, useFileDrag } from "../../shared/file-dnd";

export function FileTreeContainer() {
  const data = useLoaderData({ strict: false }) as
    | { treePromise?: Promise<FlatTreeNode[]> }
    | undefined;

  if (data?.treePromise) {
    use(data.treePromise);
  }

  const {
    visibleNodes,
    openFolders,
    controller,
    mutations,
    selection,
  } = useAppContext();
  const { isDraggingFile, handleFilePointerDown } = useFileDrag();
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
