import { useEffect, useRef } from "react";
import { folderUriFor, isMarkdownPath, type LeafMode } from "@workspace/utils";
import { type ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import {
  isPathBookmarked,
  subscribeBookmarks,
  toggleBookmarkPath,
} from "../../features/bookmarks";
import { prefetchNote } from "../../features/editor";
import {
  getSetting,
  setSetting,
  useSetting,
  type FileSortOrder,
} from "../../features/settings";
import {
  useVaultExplorerStore,
  useVaultTreeStore,
  type FlatTreeNode,
} from "../../features/vault";
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../../shared/app";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";
import {
  moveEntries,
  openNote,
  refreshTree,
  renameEntry,
} from "../../shared/actions/workspaceActions";
import { getActiveNote } from "../../shared/hooks/useActiveNote";
import { getOrCreateBootTransport } from "../../shared/session/bootTransport";
import { getActiveBasaltHost } from "../../shared/session/hostRef";
import { FileExplorerToolbar } from "./FileExplorerToolbar";
import {
  mountFileExplorerView,
  type FileExplorerViewHandle,
} from "./FileExplorerView";

export interface FileExplorerViewProps extends ViewProps {
  /** Explicit hub/leaf props the registry wrapper passes to every view. */
  app?: App;
  leaf?: WorkspaceLeaf;
}

/**
 * Thin compatibility wrapper mounting the native `FileExplorerView`
 * controller until shared registration wiring switches `"file-explorer"` to
 * `createFileExplorerBasaltView`.
 */
export function FileExplorerView({ app }: FileExplorerViewProps) {
  const viewServices = useViewServices();
  const vaultPath = viewServices.vaultPath;
  const endpoints = viewServices.endpoints;
  const workspace = app?.workspace as Workspace | undefined;
  const sortOrder = (useSetting("fileSortOrder") ??
    "name-asc") as FileSortOrder;
  const autoReveal = useSetting("autoRevealActiveFile") ?? false;

  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<FileExplorerViewHandle | null>(null);
  const latestRef = useRef({
    vaultPath,
    endpoints,
    workspace,
    sortOrder,
    autoReveal,
  });
  latestRef.current = { vaultPath, endpoints, workspace, sortOrder, autoReveal };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const treeState = useVaultTreeStore.getState();
    const events = getAppRuntime()?.app?.events ?? app?.events;
    const fileDrag = getActiveBasaltHost()?.fileDrag;

    const handle = mountFileExplorerView(el, {
      vaultPath: latestRef.current.vaultPath,
      openFolders: treeState.openFolders,
      initialSortOrder: latestRef.current.sortOrder,
      initialAutoReveal: latestRef.current.autoReveal,
      fileDrag,
      prefetchMarkdown: (path) => {
        if (isMarkdownPath(path)) {
          void prefetchNote(path, getOrCreateBootTransport()).catch(() => {});
        }
      },
      treeSource: {
        getTreeIndex: () => useVaultTreeStore.getState().treeIndex,
        subscribe: (listener) =>
          useVaultTreeStore.subscribe(
            (s) => s.treeIndex,
            (index) => listener(index),
          ),
      },
      getEndpoints: () => latestRef.current.endpoints ?? null,
      getActiveNotePath: () => {
        const active = getActiveNote();
        return active ? { path: active.path, name: active.name } : null;
      },
      isLeftDockCollapsed: () =>
        Boolean(latestRef.current.workspace?.leftSplit.collapsed),
      onOpenNode: (node: FlatTreeNode, mode: LeafMode) => {
        const targetPath =
          node.kind === "folder" ? folderUriFor(node.path) : node.path;
        void openNote(targetPath, { mode }).catch((err) =>
          console.error("[open] failed:", err),
        );
      },
      onOpenCreatedNote: (note) => {
        void openNote(note.path, {
          renameOnOpen: note.renameOnOpen,
          mode: note.mode,
        });
      },
      onCloseActiveNote: () => {
        const ws = latestRef.current.workspace;
        const active = ws?.activeLeaf;
        if (ws && active) ws.closeLeaf(active);
      },
      onPathsMoved: moveEntries,
      onRenameNode: renameEntry,
      onRefreshTree: refreshTree,
      onRequestDelete: (items) => {
        if (items.length === 0) return;
        const displayName =
          items.length === 1 ? items[0]!.name : `${items.length} items`;
        useVaultExplorerStore.getState().requestDelete(
          items.map((item) => item.path),
          displayName,
        );
      },
      onOpenFoldersChange: (next) => {
        useVaultTreeStore.getState().setOpenFolders(next);
      },
      onSelectionChange: (next) => {
        useVaultExplorerStore.getState().setSelection(next);
      },
      onSortOrderChange: (order) => {
        setSetting("fileSortOrder", order);
      },
      onToggleAutoReveal: (nextValue) => {
        setSetting("autoRevealActiveFile", nextValue);
      },
      isBookmarked: (path) => isPathBookmarked(path),
      onToggleBookmark: (path, type) => {
        void toggleBookmarkPath(path, type);
      },
      onSubscribeLayout: events
        ? (listener) => events.on("workspace:layout-changed", listener)
        : undefined,
      onSubscribeActiveNote: events
        ? (listener) => events.on("workspace:active-note-changed", listener)
        : undefined,
    });
    handleRef.current = handle;

    const unsubOpenFolders = useVaultTreeStore.subscribe(
      (s) => s.openFolders,
      (openFolders) => {
        handle.syncFromExternal({ openFolders });
      },
    );
    const unsubSelection = useVaultExplorerStore.subscribe((s, prev) => {
      if (s.selectedIds !== prev.selectedIds) {
        handle.controller.setSelection(s.selectedIds);
      }
    });
    const unsubBookmarks = subscribeBookmarks(() => {
      handle.controller.notifyMenuChanged();
    });

    return () => {
      unsubBookmarks();
      unsubSelection();
      unsubOpenFolders();
      handle.destroy();
      handleRef.current = null;
    };
  }, [app?.events]);

  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;
    handle.controller.setVaultPath(vaultPath ?? null);
    handle.syncFromExternal({
      sortOrder: (getSetting("fileSortOrder") ?? sortOrder) as FileSortOrder,
      autoReveal,
    });
  }, [vaultPath, sortOrder, autoReveal]);

  return <div ref={hostRef} className="h-full min-h-0 flex-1" />;
}

export { FileExplorerToolbar };
