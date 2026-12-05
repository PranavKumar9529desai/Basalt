import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { basename } from "@workspace/utils";
import type { BaseRow } from "../types";

export interface FolderToolbarSelection {
  selectedPaths: string[];
  rows: BaseRow[];
  onMove: (sourcePaths: string[], folderPath: string) => void;
  onDelete: () => void;
  onClear: () => void;
  onSelectAll: () => void;
}

interface FolderSelectionControlsProps {
  selection: FolderToolbarSelection;
}

/** In-place batch actions that replace the normal folder toolbar while selecting. */
export function FolderSelectionControls({
  selection,
}: FolderSelectionControlsProps) {
  const moveTargets = selection.rows.filter(
    (row) => row.is_folder && !selection.selectedPaths.includes(row.path),
  );

  return (
    <div className="shrink-0">
      <div
        data-folder-toolbar="true"
        data-folder-toolbar-selection="true"
        className="flex h-9 items-center gap-2 px-3"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            data-folder-selection-count="true"
            className="sat-type-compact font-medium text-[var(--sat-text-primary)]"
          >
            {selection.selectedPaths.length} selected
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={selection.onSelectAll}
          >
            Select all
          </Button>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={moveTargets.length === 0}
                />
              }
            >
              <Icon name="folder" size={14} />
              <span>Move to…</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              {moveTargets.map((row) => (
                <DropdownMenuItem
                  key={row.path}
                  onClick={() => selection.onMove([...selection.selectedPaths], row.path)}
                >
                  <Icon name="folder" size={14} />
                  <span className="truncate">{basename(row.path)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={selection.onDelete}
            className="text-[var(--sat-state-danger)] hover:text-[var(--sat-state-danger)]"
          >
            Delete
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={selection.onClear}
          >
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
