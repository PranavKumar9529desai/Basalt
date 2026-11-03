import {
  IconArrowsSort,
  IconFilePlus,
  IconFocus2,
  IconFold,
  IconFoldDown,
  IconFolderPlus,
} from "@tabler/icons-react";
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
import { dirname } from "@workspace/ui";
import { useCallback, useEffect } from "react";
import {
  setSetting,
  useSetting,
  type FileSortOrder,
} from "../../features/settings";
import { SORT_OPTIONS, useVaultNode } from "../../features/vault";
import { useVaultTree, useVaultUiStore } from "../../shared";
import { useActiveNoteStore } from "../../features/editor";

export function FileExplorerToolbar() {
  const controller = useVaultUiStore((s) => s.controller);
  const activeNotePath = useActiveNoteStore((s) => s.activeNote?.path ?? null);
  const { openFolders, expandAll, collapseAll, openFolder, sortOrder, setSortOrder } =
    useVaultTree();
  const activeNode = useVaultNode(activeNotePath);

  const currentSortOrder = (useSetting("fileSortOrder") ??
    sortOrder ??
    "name-asc") as FileSortOrder;
  const autoReveal = useSetting("autoRevealActiveFile") ?? false;

  const revealActiveFile = useCallback(() => {
    if (!activeNode || !controller) return;

    const parentDir = dirname(activeNode.path);
    if (parentDir) {
      openFolder(parentDir);
    }
    controller.selectNode(activeNode.path);
  }, [activeNode, openFolder, controller]);

  // Keep tree node revealed when auto-reveal mode is active
  useEffect(() => {
    if (autoReveal && activeNotePath) {
      revealActiveFile();
    }
  }, [autoReveal, activeNotePath, revealActiveFile]);

  // The toolbar is inert until the shell has published the controller.
  if (!controller) return null;

  const isAnyFolderOpen = openFolders.size > 0;

  return (
    <div className="flex items-center justify-center gap-0.5">
      <ToolbarIconButton
        className="h-6 w-7"
        label="New note"
        icon={<IconFilePlus size={16} stroke={2} />}
        onClick={controller.createNoteInstant}
      />

      <ToolbarIconButton
        className="h-6 w-7"
        label="New folder"
        icon={<IconFolderPlus size={16} stroke={2} />}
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
                <IconArrowsSort size={16} stroke={2} />
              </DropdownMenuTrigger>
            }
          />
          <TooltipContent side="bottom">
            <span className="text-xs">Change sort order</span>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="center" side="bottom" className="min-w-52">
          <DropdownMenuRadioGroup
            value={currentSortOrder}
            onValueChange={(val) => {
              const next = val as FileSortOrder;
              setSortOrder(next);
              setSetting("fileSortOrder", next);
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
        icon={<IconFocus2 size={16} stroke={2} />}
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
            <IconFold size={16} stroke={2} />
          ) : (
            <IconFoldDown size={16} stroke={2} />
          )
        }
        onClick={isAnyFolderOpen ? collapseAll : expandAll}
      />
    </div>
  );
}
