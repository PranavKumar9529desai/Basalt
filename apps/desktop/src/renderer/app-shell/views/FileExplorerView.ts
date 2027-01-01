/**
 * Native imperative mount for the File Explorer view (ADR-0149 / ADR-0151).
 * Composes the native toolbar, columnar virtualized tree, context menu, drag
 * ghost, and delete confirmation dialog with zero React and zero Zustand
 * store mirroring.
 */
import { expectSuccess } from "@workspace/platform";
import { DisposableStore } from "@workspace/utils/pure";
import type { VaultTreeController } from "../../features/vault/runtime";
import type { FileSortOrder } from "../../features/vault/types";
import type { FileDragService } from "../../shared/file-dnd/fileDragService";
import type { LeafIconViews } from "./FileExplorerTree";
import { createFileExplorerContextMenu } from "./FileExplorerContextMenu";
import {
  FileExplorerController,
  type FileExplorerControllerOptions,
} from "./FileExplorerController";
import { mountDeleteConfirmDialog } from "./FileExplorerDeleteDialog";
import { mountFileExplorerToolbarView } from "./FileExplorerToolbarView";
import { mountFileTreeContainerView } from "./FileTreeContainerView";

type TreeIndexLike = ReturnType<VaultTreeController["getSnapshot"]>["treeIndex"];

export interface FileExplorerTreeSource {
  getTreeIndex(): TreeIndexLike;
  subscribe(listener: (index: TreeIndexLike) => void): () => void;
}

export interface MountFileExplorerOptions
  extends Omit<FileExplorerControllerOptions, "initialOpenFolders"> {
  readonly openFolders?: Iterable<string>;
  readonly treeSource?: FileExplorerTreeSource;
  readonly fileDrag?: FileDragService;
  readonly prefetchMarkdown?: (path: string) => void;
  readonly isLeftDockCollapsed?: () => boolean;
  readonly onSubscribeLayout?: (listener: () => void) => () => void;
  readonly onSubscribeActiveNote?: (listener: () => void) => () => void;
  readonly views?: LeafIconViews;
}

export interface FileExplorerViewHandle {
  readonly element: HTMLDivElement;
  readonly controller: FileExplorerController;
  syncFromExternal(next: {
    openFolders?: Iterable<string>;
    treeIndex?: TreeIndexLike;
    sortOrder?: FileSortOrder;
    autoReveal?: boolean;
  }): void;
  onShow(): void;
  onHide(): void;
  destroy(): void;
}

export function mountFileExplorerView(
  containerEl: HTMLElement,
  options: MountFileExplorerOptions = {},
): FileExplorerViewHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let visible = true;
  let autoRevealTimer: ReturnType<typeof setTimeout> | null = null;
  let lastRevealedPath: string | null = options.getActiveNotePath?.()?.path ?? null;

  const deleteDialog = !options.onRequestDelete
    ? mountDeleteConfirmDialog(async (paths) => {
        const endpoints = options.getEndpoints?.();
        if (!endpoints || paths.length === 0) return;
        const activePath = options.getActiveNotePath?.()?.path;
        await endpoints.hostCommands
          .host_trash_paths({ paths })
          .then(expectSuccess);
        await options.onRefreshTree?.();
        if (activePath && paths.includes(activePath)) {
          options.onCloseActiveNote?.();
        }
      })
    : null;

  const controller = new FileExplorerController({
    ...options,
    initialOpenFolders: options.openFolders,
    onRequestDelete:
      options.onRequestDelete ?? ((items) => deleteDialog?.open(items)),
  });

  if (options.treeSource) {
    controller.setTreeIndex(options.treeSource.getTreeIndex());
    disposables.add(
      options.treeSource.subscribe((index) => {
        if (!destroyed) controller.setTreeIndex(index);
      }),
    );
  }

  const root = document.createElement("div");
  root.setAttribute("data-basalt-file-explorer", "");
  root.className = "flex h-full min-h-0 flex-col";

  const toolbarHost = document.createElement("div");
  const treeHost = document.createElement("div");
  treeHost.className = "flex min-h-0 flex-1 flex-col";
  root.append(toolbarHost, treeHost);

  const initialSnap = controller.getSnapshot();

  const toolbar = mountFileExplorerToolbarView(
    toolbarHost,
    {
      sortOrder: initialSnap.sortOrder,
      autoReveal: initialSnap.autoReveal,
      hasOpenFolders: initialSnap.openFolders.size > 0,
    },
    {
      onNewNote: () => void controller.createUntitledNote(),
      onNewFolder: () => controller.startFolderInline(),
      onSortOrderChange: (order) => controller.onToolbarSortOrderChange(order),
      onToggleAutoReveal: () => {
        const activePath = options.getActiveNotePath?.()?.path;
        if (activePath) controller.revealPath(activePath);
        controller.onToolbarToggleAutoReveal();
      },
      onExpandOrCollapseAll: () => controller.expandOrCollapseAll(),
    },
  );

  const treeContainer = mountFileTreeContainerView(
    treeHost,
    {
      treeIndex: initialSnap.treeIndex,
      openFolders: initialSnap.openFolders,
      selectedIds: initialSnap.selectedIds,
      cutIds: initialSnap.cutIds,
      focusedId: initialSnap.focusedId,
      ghostNode: initialSnap.ghostNode,
      renamingNode: initialSnap.renamingNode,
      views: options.views,
    },
    {
      onSelect: (node, event) => controller.onTreeSelect(node, event),
      onToggleExpand: (node, event) => controller.onTreeFolderToggle(node, event),
      onAuxClick: (node, event) => controller.onTreeAuxClick(node, event),
      onContextMenu: (node, event) => controller.onTreeContextMenu(node, event),
      onBackgroundContextMenu: (event) => controller.onTreeBackgroundContextMenu(event),
      onCommitEdit: (ghost, rawName) => void controller.commitGhostEdit(ghost, rawName),
      onCancelEdit: () => controller.cancelGhostEdit(),
      onCommitRename: (node, rawName) => void controller.commitRename(node, rawName),
      onCancelRename: () => controller.cancelRename(),
      onFocusNode: (node) => controller.setFocusedNode(node),
      onRenameRequest: (node) => controller.startRenameForNode(node),
      onCopySelection: () => void controller.copySelectedPaths(),
    },
    {
      fileDrag: options.fileDrag,
      prefetchMarkdown: options.prefetchMarkdown,
    },
  );

  const contextMenu = createFileExplorerContextMenu({
    onOpenChange: (open) => {
      if (!open) controller.closeMenu();
    },
    onNewNote: () => controller.onMenuNewNote(),
    onNewFolder: () => controller.onMenuNewFolder(),
    onCut: () => controller.onMenuCut(),
    onPaste: () => void controller.onMenuPaste(),
    onRename: () => controller.onMenuRename(),
    onDelete: () => controller.onMenuDelete(),
    onCopyPath: () => void controller.onMenuCopyPath(),
    onCopyAs: (format) => void controller.onMenuCopyAs(format),
    onBookmark: options.onToggleBookmark ? () => controller.onMenuBookmark() : undefined,
  });

  disposables.add(
    controller.subscribe((snap) => {
      if (destroyed) return;
      toolbar.update({
        sortOrder: snap.sortOrder,
        autoReveal: snap.autoReveal,
        hasOpenFolders: snap.openFolders.size > 0,
      });
      treeContainer.update({
        treeIndex: snap.treeIndex,
        openFolders: snap.openFolders,
        selectedIds: snap.selectedIds,
        cutIds: snap.cutIds,
        focusedId: snap.focusedId,
        ghostNode: snap.ghostNode,
        renamingNode: snap.renamingNode,
      });
      contextMenu.update(snap.menu);
    }),
  );

  const scheduleAutoReveal = () => {
    if (!visible || !controller.getAutoReveal() || options.isLeftDockCollapsed?.()) {
      return;
    }
    const nextPath = options.getActiveNotePath?.()?.path ?? null;
    if (!nextPath || nextPath === lastRevealedPath) return;
    lastRevealedPath = nextPath;
    if (autoRevealTimer !== null) clearTimeout(autoRevealTimer);
    autoRevealTimer = setTimeout(() => {
      autoRevealTimer = null;
      if (!destroyed && visible && controller.getAutoReveal()) {
        controller.revealPath(nextPath);
      }
    }, 0);
  };

  if (options.onSubscribeActiveNote) {
    disposables.add(options.onSubscribeActiveNote(scheduleAutoReveal));
  }
  if (options.onSubscribeLayout) {
    disposables.add(options.onSubscribeLayout(scheduleAutoReveal));
  }

  containerEl.replaceChildren(root);

  return {
    element: root,
    controller,
    syncFromExternal(next) {
      if (destroyed) return;
      if (next.treeIndex) controller.setTreeIndex(next.treeIndex);
      if (next.openFolders) controller.setOpenFolders(next.openFolders, false);
      if (next.sortOrder) controller.setSortOrder(next.sortOrder);
      if (next.autoReveal !== undefined) controller.setAutoReveal(next.autoReveal);
    },
    onShow() {
      visible = true;
    },
    onHide() {
      visible = false;
      if (autoRevealTimer !== null) {
        clearTimeout(autoRevealTimer);
        autoRevealTimer = null;
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (autoRevealTimer !== null) {
        clearTimeout(autoRevealTimer);
        autoRevealTimer = null;
      }
      disposables.dispose();
      deleteDialog?.destroy();
      contextMenu.destroy();
      treeContainer.destroy();
      toolbar.destroy();
      controller.dispose();
      root.remove();
    },
  };
}
