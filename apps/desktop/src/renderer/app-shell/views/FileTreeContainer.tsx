import { useEffect, useRef } from "react";
import { isMarkdownPath } from "@workspace/ui";
import { prefetchNote } from "../../features/editor";
import {
  useVaultExplorerStore,
  useVaultTree,
  type UseVaultControllerReturn,
  type UseVaultMutationsReturn,
} from "../../features/vault";
import {
  createFileDragService,
  type FileDragService,
} from "../../shared/file-dnd";
import { getOrCreateBootTransport } from "../../shared/session/bootTransport";
import { getActiveBasaltHost } from "../../shared/session/hostRef";
import {
  mountFileTreeContainerView,
  type FileTreeContainerHandle,
} from "./FileTreeContainerView";

interface FileTreeContainerProps {
  controller: UseVaultControllerReturn;
  mutations: UseVaultMutationsReturn;
  fileDrag?: FileDragService;
}

/**
 * Thin compatibility wrapper mounting the native `FileTreeContainerView`.
 */
export function FileTreeContainer({
  controller,
  mutations,
  fileDrag: injectedFileDrag,
}: FileTreeContainerProps) {
  const { treeIndex, openFolders } = useVaultTree();
  const selectedIds = useVaultExplorerStore((s) => s.selectedIds);
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<FileTreeContainerHandle | null>(null);
  const fallbackRef = useRef<FileDragService | null>(null);
  const latestRef = useRef({
    controller,
    mutations,
    treeIndex,
    openFolders,
    selectedIds,
  });
  latestRef.current = {
    controller,
    mutations,
    treeIndex,
    openFolders,
    selectedIds,
  };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (!injectedFileDrag && !getActiveBasaltHost()?.fileDrag && !fallbackRef.current) {
      fallbackRef.current = createFileDragService();
    }
    const fileDrag =
      injectedFileDrag ?? getActiveBasaltHost()?.fileDrag ?? fallbackRef.current!;
    const init = latestRef.current;

    const handle = mountFileTreeContainerView(
      el,
      {
        treeIndex: init.treeIndex,
        openFolders: init.openFolders,
        selectedIds: init.selectedIds,
        cutIds: init.controller.cutIds,
        ghostNode: init.mutations.ghostNode
          ? {
              id: init.mutations.ghostNode.id ?? "__ghost__",
              name: init.mutations.ghostNode.name,
              isFolder: Boolean(init.mutations.ghostNode.isFolder),
              depth: init.mutations.ghostNode.depth,
              parentPath: init.mutations.ghostNode.parentPath,
              isEditing: true,
            }
          : null,
        renamingNode: init.mutations.renamingNode
          ? {
              id: init.mutations.renamingNode.id ?? "",
              name: init.mutations.renamingNode.name,
              isFolder: Boolean(init.mutations.renamingNode.isFolder),
              depth: init.mutations.renamingNode.depth,
              parentPath: init.mutations.renamingNode.parentPath,
              isEditing: true,
            }
          : null,
      },
      {
        onSelect: (node, event) =>
          latestRef.current.controller.onTreeFileClick(
            node,
            event as unknown as React.UIEvent,
          ),
        onToggleExpand: (node, event) =>
          latestRef.current.controller.onTreeFolderToggle(
            node,
            event as unknown as React.UIEvent,
          ),
        onAuxClick: (node, event) =>
          latestRef.current.controller.onTreeFileAuxClick(
            node,
            event as unknown as React.MouseEvent,
          ),
        onContextMenu: (node, event) =>
          latestRef.current.controller.onTreeContextMenu(
            node,
            event as unknown as React.MouseEvent,
          ),
        onBackgroundContextMenu: (event) =>
          latestRef.current.controller.onTreeBackgroundContextMenu(
            event as unknown as React.MouseEvent,
          ),
        onCommitEdit: (ghost, newName) =>
          void latestRef.current.controller.handleCommitEdit(ghost, newName),
        onCancelEdit: () => latestRef.current.controller.handleCancelEdit(),
        onCommitRename: (node, newName) =>
          void latestRef.current.controller.handleCommitRename(node, newName),
        onCancelRename: () => latestRef.current.controller.handleCancelRename(),
      },
      {
        fileDrag,
        prefetchMarkdown: (path) => {
          if (isMarkdownPath(path)) {
            void prefetchNote(path, getOrCreateBootTransport()).catch(() => {});
          }
        },
      },
    );
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
      fallbackRef.current?.dispose();
      fallbackRef.current = null;
    };
  }, [injectedFileDrag]);

  useEffect(() => {
    handleRef.current?.update({
      treeIndex,
      openFolders,
      selectedIds,
      cutIds: controller.cutIds,
      ghostNode: mutations.ghostNode
        ? {
            id: mutations.ghostNode.id ?? "__ghost__",
            name: mutations.ghostNode.name,
            isFolder: Boolean(mutations.ghostNode.isFolder),
            depth: mutations.ghostNode.depth,
            parentPath: mutations.ghostNode.parentPath,
            isEditing: true,
          }
        : null,
      renamingNode: mutations.renamingNode
        ? {
            id: mutations.renamingNode.id ?? "",
            name: mutations.renamingNode.name,
            isFolder: Boolean(mutations.renamingNode.isFolder),
            depth: mutations.renamingNode.depth,
            parentPath: mutations.renamingNode.parentPath,
            isEditing: true,
          }
        : null,
    });
  }, [
    treeIndex,
    openFolders,
    selectedIds,
    controller.cutIds,
    mutations.ghostNode,
    mutations.renamingNode,
  ]);

  return <div ref={hostRef} className="flex min-h-0 flex-1 flex-col" />;
}
