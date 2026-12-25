import { useEffect, useRef } from "react";
import {
  setSetting,
  useSetting,
  type FileSortOrder,
} from "../../features/settings";
import {
  useVaultExplorerStore,
  useVaultTreeStore,
} from "../../features/vault";
import type { Workspace } from "../../features/workspace";
import {
  createUntitledLeaf,
  revealFolder,
} from "../../shared/actions/workspaceActions";
import { getActiveNote } from "../../shared/hooks/useActiveNote";
import {
  mountFileExplorerToolbarView,
  type FileExplorerToolbarHandle,
} from "./FileExplorerToolbarView";

export interface FileExplorerToolbarProps {
  onNewFolder?: () => void;
  /** Explicit workspace prop; the explorer view receives it from the hub. */
  workspace?: Workspace;
}

/**
 * Thin compatibility wrapper mounting the native `FileExplorerToolbarView`.
 */
export function FileExplorerToolbar({
  onNewFolder,
}: FileExplorerToolbarProps = {}) {
  const isAnyFolderOpen = useVaultTreeStore((s) => s.openFolders.size > 0);
  const currentSortOrder = (useSetting("fileSortOrder") ??
    "name-asc") as FileSortOrder;
  const autoReveal = useSetting("autoRevealActiveFile") ?? false;

  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<FileExplorerToolbarHandle | null>(null);
  const latestRef = useRef({
    onNewFolder,
    currentSortOrder,
    autoReveal,
    isAnyFolderOpen,
  });
  latestRef.current = { onNewFolder, currentSortOrder, autoReveal, isAnyFolderOpen };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountFileExplorerToolbarView(
      el,
      {
        sortOrder: latestRef.current.currentSortOrder,
        autoReveal: latestRef.current.autoReveal,
        hasOpenFolders: latestRef.current.isAnyFolderOpen,
      },
      {
        onNewNote: () => void createUntitledLeaf("note"),
        onNewFolder: () => {
          if (latestRef.current.onNewFolder) {
            latestRef.current.onNewFolder();
            return;
          }
          useVaultExplorerStore.getState().setGhostNode({
            id: "__ghost__",
            name: "",
            isFolder: true,
            depth: 0,
            isEditing: true,
          });
        },
        onSortOrderChange: (order) => {
          setSetting("fileSortOrder", order);
        },
        onToggleAutoReveal: () => {
          const path = getActiveNote()?.path;
          if (path) revealFolder(path);
          setSetting("autoRevealActiveFile", !latestRef.current.autoReveal);
        },
        onExpandOrCollapseAll: () => {
          const store = useVaultTreeStore.getState();
          if (store.openFolders.size > 0) {
            store.setOpenFolders(new Set());
            return;
          }
          store.setOpenFolders(
            new Set(
              store.treeNodes
                .filter((n) => n.kind === "folder")
                .map((n) => n.path),
            ),
          );
        },
      },
    );
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update({
      sortOrder: currentSortOrder,
      autoReveal,
      hasOpenFolders: isAnyFolderOpen,
    });
  }, [currentSortOrder, autoReveal, isAnyFolderOpen]);

  return <div ref={hostRef} />;
}
