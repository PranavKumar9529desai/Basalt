import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { useCallback, useEffect, useRef } from "react";
import {
  setSetting,
  useSetting,
  type FileSortOrder,
} from "../../features/settings";
import { SORT_OPTIONS } from "../../features/vault";
import { useVaultTree, useVaultWorkspace } from "../../shared";
import { useActiveNote } from "../../shared/hooks/useActiveNote";
import { useTabsStore } from "../../features/tabs";

export function FileExplorerToolbar() {
  const controller = useVaultWorkspace((s) => s?.controller);
  const activeNotePath = useActiveNote()?.path ?? null;
  const { openFolders, expandAll, collapseAll } = useVaultTree();

  const currentSortOrder = (useSetting("fileSortOrder") ??
    "name-asc") as FileSortOrder;
  const autoReveal = useSetting("autoRevealActiveFile") ?? false;
  const leftDockCollapsed = useTabsStore(
    (s) => s.docks.left?.collapsed ?? false,
  );

  const revealActiveFile = useCallback(() => {
    if (!activeNotePath) return;
    controller?.selectNode(activeNotePath);
  }, [activeNotePath, controller]);

  // Ref-read so the effect fires on navigation only: re-running `selectNode`
  // when the controller identity changed fed the shell render back into
  // itself ("Maximum update depth exceeded").
  const revealRef = useRef(revealActiveFile);
  useEffect(() => {
    revealRef.current = revealActiveFile;
  }, [revealActiveFile]);
  useEffect(() => {
    if (!autoReveal || !activeNotePath || leftDockCollapsed) return;
    const reveal = setTimeout(() => revealRef.current(), 0);
    return () => clearTimeout(reveal);
  }, [autoReveal, activeNotePath, leftDockCollapsed]);

  // The toolbar is inert until the shell has published the controller.
  if (!controller) return null;

  const isAnyFolderOpen = openFolders.size > 0;

  return (
    <div className="flex items-center justify-center gap-0.5">
      <ToolbarIconButton
        className="h-6 w-7"
        label="New note"
        icon={<Icon name="file-plus" size={16} stroke={2} />}
        onClick={controller.createNoteInstant}
      />

      <ToolbarIconButton
        className="h-6 w-7"
        label="New folder"
        icon={<Icon name="folder-plus" size={16} stroke={2} />}
        onClick={controller.startFolderInline}
      />

      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Change sort order"
                    className="h-6 w-7 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                  />
                }
              >
                <Icon name="arrows-sort" size={16} stroke={2} />
              </DropdownMenuTrigger>
            }
          />
          <TooltipContent side="bottom">
            <span className="sat-type-compact">Change sort order</span>
          </TooltipContent>
        </Tooltip>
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
        label={
          autoReveal
            ? "Auto-reveal active file (on)"
            : "Auto-reveal active file"
        }
        icon={<Icon name="focus2" size={16} stroke={2} />}
        onClick={() => {
          revealActiveFile();
          setSetting("autoRevealActiveFile", !autoReveal);
        }}
        active={autoReveal}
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
