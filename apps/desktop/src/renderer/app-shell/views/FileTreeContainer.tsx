import { useCallback, useMemo } from "react";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../../features/editor";
import { getOrCreateBootTransport } from "../../shared/session/bootTransport";
import { getActiveBasaltHost } from "../../shared/session/hostRef";
import {
  FileTree,
  useVaultExplorerStore,
  useVaultTree,
  type FlatTreeNode,
  type UseVaultControllerReturn,
  type UseVaultMutationsReturn,
} from "../../features/vault";
import {
  createFileDragService,
  FileDragGhost,
  useFileDrag,
  type FileDragService,
} from "../../shared/file-dnd";

interface FileTreeContainerProps {
  controller: UseVaultControllerReturn;
  mutations: UseVaultMutationsReturn;
  fileDrag?: FileDragService;
}

export function FileTreeContainer({
  controller,
  mutations,
  fileDrag: injectedFileDrag,
}: FileTreeContainerProps) {
  const { visibleNodes, openFolders } = useVaultTree();
  const selectedIds = useVaultExplorerStore((s) => s.selectedIds);
  const fallbackService = useMemo(() => createFileDragService(), []);
  const fileDrag = injectedFileDrag ?? getActiveBasaltHost()?.fileDrag ?? fallbackService;
  const { isDraggingFile, handleFilePointerDown } = useFileDrag(fileDrag);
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
      {isDraggingFile && <FileDragGhost service={fileDrag} />}
    </>
  );
}
