import { use, useCallback } from "react";
import { useLoaderData } from "@tanstack/react-router";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../../features/editor";
import { getOrCreateBootTransport } from "../../shared/session/bootTransport";
import {
  FileTree,
  useVaultExplorerStore,
  useVaultTree,
  type FlatTreeNode,
  type UseVaultControllerReturn,
  type UseVaultMutationsReturn,
} from "../../features/vault";
import { FileDragGhost, useFileDrag } from "../../shared/file-dnd";

interface FileTreeContainerProps {
  controller: UseVaultControllerReturn;
  mutations: UseVaultMutationsReturn;
}

export function FileTreeContainer({
  controller,
  mutations,
}: FileTreeContainerProps) {
  const data = useLoaderData({ strict: false }) as
    | { treePromise?: Promise<FlatTreeNode[]> }
    | undefined;

  if (data?.treePromise) {
    use(data.treePromise);
  }

  const { visibleNodes, openFolders } = useVaultTree();
  const selectedIds = useVaultExplorerStore((s) => s.selectedIds);
  const { isDraggingFile, handleFilePointerDown } = useFileDrag();
  const handleDragStart = useCallback(
    (node: FlatTreeNode, e: React.PointerEvent) => {
      if (node.kind !== "folder" && node.path && isMarkdownPath(node.path)) {
        void prefetchNote(node.path, getOrCreateBootTransport()).catch(() => {});
      }
      handleFilePointerDown(node, e);
    },
    [handleFilePointerDown],
  );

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
