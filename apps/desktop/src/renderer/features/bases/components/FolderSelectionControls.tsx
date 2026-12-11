import { useMemo, useState } from "react";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { useViewServices } from "@workspace/views";
import {
  buildVaultFolderRows,
  folderMoveOptions,
  resolveMoveTargets,
} from "../lib/folderMove";
import { rowKey } from "../lib/rowIdentity";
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
  const services = useViewServices();
  const [moveOpen, setMoveOpen] = useState(false);

  const selectedRows = useMemo(() => {
    const selectedSet = new Set(selection.selectedPaths);
    return selection.rows.filter((row) => selectedSet.has(rowKey(row)));
  }, [selection.rows, selection.selectedPaths]);

  const candidateFolders = useMemo(
    () => buildVaultFolderRows(services.listFolders?.(), selection.rows),
    [services, selection.rows],
  );

  const moveTargets = useMemo(
    () => resolveMoveTargets(selectedRows, candidateFolders),
    [selectedRows, candidateFolders],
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
          <Popover open={moveOpen} onOpenChange={setMoveOpen}>
            <PopoverTrigger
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
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-1.5">
              <SearchablePicker
                options={folderMoveOptions(moveTargets)}
                searchPlaceholder="Filter folders…"
                listLabel="Destination folders"
                emptyMessage="No folders match"
                filterThreshold={8}
                maxHeightClassName="max-h-64"
                onEscape={() => setMoveOpen(false)}
                onSelect={(option) => {
                  setMoveOpen(false);
                  selection.onMove([...selection.selectedPaths], option.id);
                }}
              />
            </PopoverContent>
          </Popover>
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
