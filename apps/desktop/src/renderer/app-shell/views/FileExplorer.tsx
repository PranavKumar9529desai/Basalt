import { Suspense, useCallback, useMemo, useSyncExternalStore } from "react";
import {
  FileTreeContextMenu,
  FileTreeSkeleton,
} from "@workspace/ui/components/file-tree";
import { NavHeader } from "@workspace/ui/components/view-header";
import type { LeafMode } from "@workspace/utils";
import { folderUriFor } from "@workspace/utils";
import { useViewServices, type ViewProps } from "@workspace/views";
import {
  getBookmarksSnapshot,
  isPathBookmarked,
  subscribeBookmarks,
  toggleBookmarkPath,
} from "../../features/bookmarks";
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../../shared/app";
import {
  copyPathsAs,
  useVaultController,
  useVaultExplorerStore,
  useVaultMutations,
  useVaultTree,
  useVaultTreeStore,
  type FlatTreeNode,
} from "../../features/vault";
import {
  moveEntries,
  openNote,
  renameEntry,
} from "../../shared/actions/workspaceActions";
import { getActiveNote } from "../../shared/hooks/useActiveNote";
import { switchVaultOrchestrated } from "../../shared/session";
import { FileExplorerToolbar } from "./FileExplorerToolbar";
import { FileTreeContainer } from "./FileTreeContainer";

export interface FileExplorerViewProps extends ViewProps {
  /** Explicit hub/leaf props the registry wrapper passes to every view. */
  app?: App;
  leaf?: WorkspaceLeaf;
}

/**
 * File explorer view — the left dock's registered view.
 * Owns its local tree controller & context menu while explorer selection,
 * ghost/rename state, and delete-confirmation live in `useVaultExplorerStore`.
 */
export function FileExplorerView({ app }: FileExplorerViewProps) {
  const { treeNodes, visibleNodes, openFolder, toggleFolder, refreshTree } =
    useVaultTree();
  const vaultPath = useViewServices().vaultPath;
  const workspace = app?.workspace as Workspace | undefined;
  const mutations = useVaultMutations({
    onSwitchVault: switchVaultOrchestrated,
  });

  const loadNote = useCallback(
    async (note: {
      path: string;
      name: string;
      renameOnOpen?: boolean;
      mode?: LeafMode;
    }) => {
      await openNote(note.path, {
        renameOnOpen: note.renameOnOpen,
        mode: note.mode,
      });
    },
    [],
  );

  const closeNote = useCallback(() => {
    const active = workspace?.activeLeaf;
    if (workspace && active) workspace.closeLeaf(active);
  }, [workspace]);

  const editor = useMemo(
    () => ({
      get selected() {
        const active = getActiveNote();
        return active ? { name: active.name, path: active.path } : null;
      },
      loadNote,
      closeNote,
    }),
    [loadNote, closeNote],
  );

  const onFileOpen = useCallback((node: FlatTreeNode, mode: LeafMode) => {
    const targetPath =
      node.kind === "folder" ? folderUriFor(node.path) : node.path;
    void openNote(targetPath, { mode }).catch((err) =>
      console.error("[open] failed:", err),
    );
  }, []);

  const controller = useVaultController({
    treeNodes,
    visibleNodes,
    vaultPath,
    editor,
    mutations,
    openFolder,
    toggleFolder,
    refreshTree,
    onFileOpen,
    onPathsMoved: moveEntries,
    onRenameNode: renameEntry,
  });

  const targetNode = controller.contextMenu.menuState.target?.node;
  useSyncExternalStore(subscribeBookmarks, getBookmarksSnapshot);
  const isTargetBookmarked = targetNode
    ? isPathBookmarked(targetNode.path)
    : false;
  const handleBookmarkTarget = useCallback(() => {
    if (!targetNode) return;
    const type = targetNode.kind === "folder" ? "folder" : "file";
    void toggleBookmarkPath(targetNode.path, type);
  }, [targetNode]);

  // Obsidian parity: Ctrl/Cmd+C in the tree copies the selected nodes'
  // vault-relative paths to the OS clipboard.
  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.key.toLowerCase() !== "c") return;
      const selectedIds = useVaultExplorerStore.getState().selectedIds;
      if (selectedIds.size === 0) return;
      const currentVisible = useVaultTreeStore.getState().visibleNodes;
      const selectedNodes = currentVisible.filter((n) =>
        selectedIds.has(n.path),
      );
      if (selectedNodes.length === 0) return;
      e.preventDefault();
      void copyPathsAs(
        "path",
        selectedNodes.map((n) => ({ path: n.path, name: n.name })),
        vaultPath,
      );
    },
    [vaultPath],
  );

  return (
    <div
      onKeyDownCapture={handleTreeKeyDown}
      className="flex h-full min-h-0 flex-col"
    >
      <NavHeader className="text-[var(--sat-text-muted)]">
        <FileExplorerToolbar
          workspace={workspace}
          onNewFolder={controller.startFolderInline}
        />
      </NavHeader>
      <Suspense fallback={<FileTreeSkeleton />}>
        <FileTreeContainer controller={controller} mutations={mutations} />
      </Suspense>
      <FileTreeContextMenu
        open={controller.contextMenu.isOpen}
        anchor={controller.contextMenu.menuState.anchor}
        targetKind={controller.contextMenu.menuState.target?.kind ?? null}
        isMultiSelect={controller.isMultiSelectContextMenu}
        canPaste={controller.canPasteToMenuTarget}
        onOpenChange={(open) => {
          if (!open) controller.contextMenu.closeMenu();
        }}
        onNewNote={controller.onMenuNewNote}
        onNewFolder={controller.onMenuNewFolder}
        onCut={controller.onMenuCut}
        onPaste={controller.onMenuPaste}
        onRename={controller.onMenuRename}
        onDelete={controller.onMenuDelete}
        onCopyPath={controller.onCopyPath}
        onCopyAs={controller.onCopyAs}
        onBookmark={targetNode?.path ? handleBookmarkTarget : undefined}
        isBookmarked={isTargetBookmarked}
      />
    </div>
  );
}

export { FileExplorerToolbar };
