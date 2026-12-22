import { Icon } from "@workspace/ui/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { useCallback, useEffect, useState } from "react";
import {
  setSetting,
  useSetting,
  type FileSortOrder,
} from "../../features/settings";
import type { Workspace } from "../../features/workspace";
import {
  SORT_OPTIONS,
  useVaultExplorerStore,
  useVaultTreeStore,
} from "../../features/vault";
import {
  createUntitledLeaf,
  revealFolder,
} from "../../shared/actions/workspaceActions";
import { getActiveNote } from "../../shared/hooks/useActiveNote";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";

export interface FileExplorerToolbarProps {
  onNewFolder?: () => void;
  /** Explicit workspace prop; the explorer view receives it from the hub. */
  workspace?: Workspace;
}

export function FileExplorerToolbar({
  onNewFolder,
  workspace,
}: FileExplorerToolbarProps = {}) {
  const isAnyFolderOpen = useVaultTreeStore((s) => s.openFolders.size > 0);
  const expandAll = useCallback(() => {
    const { treeNodes, setOpenFolders } = useVaultTreeStore.getState();
    setOpenFolders(
      new Set(treeNodes.filter((n) => n.kind === "folder").map((n) => n.path)),
    );
  }, []);
  const collapseAll = useCallback(() => {
    useVaultTreeStore.getState().setOpenFolders(new Set());
  }, []);

  const currentSortOrder = (useSetting("fileSortOrder") ??
    "name-asc") as FileSortOrder;
  const autoReveal = useSetting("autoRevealActiveFile") ?? false;
  const [leftDockCollapsed, setLeftDockCollapsed] = useState(false);

  const revealActiveFile = useCallback(() => {
    const path = getActiveNote()?.path;
    if (!path) return;
    revealFolder(path);
  }, []);

  useEffect(() => {
    if (!workspace) return;
    setLeftDockCollapsed(workspace.leftSplit.collapsed);
    const events = getAppRuntime()?.app?.events;
    if (!events) return;
    return events.on("workspace:layout-changed", () => {
      setLeftDockCollapsed(workspace.leftSplit.collapsed);
    });
  }, [workspace]);

  useEffect(() => {
    if (!autoReveal || leftDockCollapsed || !workspace) return;
    const events = getAppRuntime()?.app?.events;
    if (!events) return;
    let lastPath = getActiveNote()?.path ?? null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        revealActiveFile();
      }, 0);
    };
    schedule();
    const unsub = events.on("workspace:active-note-changed", () => {
      const nextPath = getActiveNote()?.path ?? null;
      if (nextPath === lastPath) return;
      lastPath = nextPath;
      if (nextPath) schedule();
    });
    return () => {
      unsub();
      if (timer !== null) clearTimeout(timer);
    };
  }, [autoReveal, leftDockCollapsed, revealActiveFile, workspace]);

  const handleNewFolder = useCallback(() => {
    if (onNewFolder) {
      onNewFolder();
      return;
    }
    useVaultExplorerStore.getState().setGhostNode({
      id: "__ghost__",
      name: "",
      isFolder: true,
      depth: 0,
      isEditing: true,
    });
  }, [onNewFolder]);

  return (
    <div className="flex items-center justify-center gap-0.5">
      <ToolbarIconButton
        className="h-6 w-7"
        label="New note"
        icon={<Icon name="file-plus" size={16} stroke={2} />}
        onClick={() => void createUntitledLeaf("note")}
      />

      <ToolbarIconButton
        className="h-6 w-7"
        label="New folder"
        icon={<Icon name="folder-plus" size={16} stroke={2} />}
        onClick={handleNewFolder}
      />

      <DropdownMenu>
        <ToolbarIconButton
          label="Change sort order"
          className="h-6 w-7"
          icon={<Icon name="arrows-sort" size={16} stroke={2} />}
          composeTrigger={(trigger) => <DropdownMenuTrigger render={trigger} />}
        />
        <DropdownMenuContent align="center" side="bottom" className="min-w-52">
          <DropdownMenuRadioGroup
            value={currentSortOrder}
            onValueChange={(val) => {
              setSetting("fileSortOrder", val as FileSortOrder);
            }}
          >
            {SORT_OPTIONS.map((opt) => (
              <DropdownMenuRadioItem key={opt.id} value={opt.id}>
                {opt.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <ToolbarIconButton
        className="h-6 w-7"
        label="Auto-reveal active file"
        icon={<Icon name="focus2" size={16} stroke={2} />}
        onClick={() => {
          revealActiveFile();
          setSetting("autoRevealActiveFile", !autoReveal);
        }}
        active={autoReveal}
        pressed={autoReveal}
      />

      <ToolbarIconButton
        className="h-6 w-7"
        label={isAnyFolderOpen ? "Collapse all" : "Expand all"}
        icon={
          isAnyFolderOpen ? (
            <Icon name="fold" size={16} stroke={2} />
          ) : (
            <Icon name="fold-down" size={16} stroke={2} />
          )
        }
        onClick={isAnyFolderOpen ? collapseAll : expandAll}
      />
    </div>
  );
}
