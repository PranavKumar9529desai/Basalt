import { useCallback } from "react";
import { FileTree, copyPathsAs } from "../../features/vault";
import { useAppContext } from "../../shared";
import { FileDragGhost, useFileDrag } from "../../shared/file-dnd";
import { FileExplorerToolbar } from "./FileExplorerToolbar";
/**
 * File explorer view — the left dock's registered view.
 * Self-contained: reads the workspace context instead of receiving
 * prop drills from the shell.
 */
export function FileExplorerView() {
  const {
    visibleNodes,
    openFolders,
    controller,
    mutations,
    selection,
    vaultPath,
  } = useAppContext();
  const { isDraggingFile, handleFilePointerDown } = useFileDrag();

  // Obsidian parity: Ctrl/Cmd+C in the tree copies the selected nodes'
  // vault-relative paths to the OS clipboard.
  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.key.toLowerCase() !== "c") return;
      const selectedNodes = visibleNodes.filter((n) =>
        selection.selectedIds.has(n.path),
      );
      if (selectedNodes.length === 0) return;
      e.preventDefault();
      void copyPathsAs(
        "path",
        selectedNodes.map((n) => ({ relPath: n.relPath, name: n.name })),
        vaultPath,
      );
    },
    [visibleNodes, selection.selectedIds, vaultPath],
  );

  return (
    <div
      onKeyDownCapture={handleTreeKeyDown}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="flex h-8 shrink-0 items-center justify-center border-b border-[var(--sat-layout-border)]/40 px-2 py-0.5 text-[var(--sat-text-muted)]">
        <FileExplorerToolbar />
      </div>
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
    </div>
  );
}

export { FileExplorerToolbar };
