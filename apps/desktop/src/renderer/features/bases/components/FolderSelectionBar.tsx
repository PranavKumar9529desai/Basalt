import { basename } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import type { BaseRow } from "../types";

interface FolderSelectionBarProps {
  selectedPaths: string[];
  rows: BaseRow[];
  onMove: (sourcePaths: string[], folderPath: string) => void;
  onDelete: () => void;
  onClear: () => void;
}

export function FolderSelectionBar({
  selectedPaths,
  rows,
  onMove,
  onDelete,
  onClear,
}: FolderSelectionBarProps) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-2 sat-type-compact">
      <span className="mr-1 text-[var(--sat-text-secondary)]">{selectedPaths.length} selected</span>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" />}>Move to…</DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {rows.filter((row) => row.is_folder && !selectedPaths.includes(row.path)).map((row) => (
            <DropdownMenuItem key={row.path} onClick={() => onMove(selectedPaths, row.path)}>
              {basename(row.path)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button type="button" variant="destructive" size="sm" onClick={onDelete}>Delete</Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>Clear</Button>
    </div>
  );
}
