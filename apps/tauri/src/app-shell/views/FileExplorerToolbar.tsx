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
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { useCallback, useEffect } from "react";
import {
  setSetting,
  useSetting,
  type FileSortOrder,
} from "../../features/settings";
import { SORT_OPTIONS } from "../../features/vault";
import { useAppContext } from "../../shared";

function ToolbarIconButton({
  label,
  icon,
  onClick,
  active,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            onClick={onClick}
            className={cn(
              "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
              active &&
                "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]",
            )}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <span className="text-xs">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

export function FileExplorerToolbar() {
  const {
    controller,
    openFolders,
    expandAll,
    collapseAll,
    treeNodes,
    openFolder,
    activeNote,
    sortOrder,
    setSortOrder,
  } = useAppContext();

  const currentSortOrder = (useSetting("fileSortOrder") ??
    sortOrder ??
    "name-asc") as FileSortOrder;
  const autoReveal = useSetting("autoRevealActiveFile") ?? false;

  const revealActiveFile = useCallback(() => {
    if (!activeNote?.path) return;
    const node = treeNodes.find((n) => n.path === activeNote.path);
    if (!node) return;

    const lastSlash = Math.max(
      node.relPath.lastIndexOf("/"),
      node.relPath.lastIndexOf("\\"),
    );
    if (lastSlash !== -1) {
      openFolder(node.relPath.slice(0, lastSlash));
    }
    controller.selectNode(node.relPath);
  }, [activeNote?.path, treeNodes, openFolder, controller]);

  // Keep tree node revealed when auto-reveal mode is active
  useEffect(() => {
    if (autoReveal && activeNote?.path) {
      revealActiveFile();
    }
  }, [autoReveal, activeNote?.path, revealActiveFile]);

  const isAnyFolderOpen = openFolders.size > 0;

  return (
    <div className="flex items-center justify-center gap-1">
      <ToolbarIconButton
        label="New note"
        icon={<IconFilePlus size={16} stroke={1.5} />}
        onClick={controller.createNoteInstant}
      />

      <ToolbarIconButton
        label="New folder"
        icon={<IconFolderPlus size={16} stroke={1.5} />}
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
                    className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                  />
                }
              >
                <IconArrowsSort size={16} stroke={1.5} />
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
        label={
          autoReveal
            ? "Auto-reveal active file (on)"
            : "Auto-reveal active file"
        }
        icon={<IconFocus2 size={16} stroke={1.5} />}
        onClick={() => {
          revealActiveFile();
          setSetting("autoRevealActiveFile", !autoReveal);
        }}
        active={autoReveal}
      />

      <ToolbarIconButton
        label={isAnyFolderOpen ? "Collapse all" : "Expand all"}
        icon={
          isAnyFolderOpen ? (
            <IconFold size={16} stroke={1.5} />
          ) : (
            <IconFoldDown size={16} stroke={1.5} />
          )
        }
        onClick={isAnyFolderOpen ? collapseAll : expandAll}
      />
    </div>
  );
}
