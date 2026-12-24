import { useState } from "react";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@workspace/ui/components/ui/dropdown-menu";
import { dirname, folderUriFor } from "@workspace/utils";
import { useViewServices } from "@workspace/views/react";
import { buildVaultFolderRows, folderMoveOptions, resolveMoveTargets } from "../lib/folderMove";
import type { FolderPathRow, FolderViewEntry } from "../types";

export interface FolderEntryMenuItemsProps {
  entry: FolderViewEntry;
  folderRows: readonly FolderPathRow[];
  closeMenu: () => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRenameRow?: (entry: FolderViewEntry) => void;
  onDuplicateRow?: (entry: FolderViewEntry) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onRevealFolder?: (folderPath: string) => void;
  onDeleteRow?: (entry: FolderViewEntry) => void;
}

export function FolderEntryMenuItems({
  entry,
  folderRows,
  closeMenu,
  openTarget,
  onRenameRow,
  onDuplicateRow,
  onMoveToFolder,
  onRevealFolder,
  onDeleteRow,
}: FolderEntryMenuItemsProps) {
  const [moveViewOpen, setMoveViewOpen] = useState(false);
  const targetUri = entry.is_folder ? folderUriFor(entry.path) : entry.path;
  const moveTargets = onMoveToFolder ? resolveMoveTargets([entry], folderRows) : [];
  const canDuplicate = !entry.is_folder && Boolean(onDuplicateRow);

  if (moveViewOpen && moveTargets.length > 0 && onMoveToFolder) {
    return (
      <div data-folder-move-view="true" className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="Back to actions"
            onClick={() => setMoveViewOpen(false)}
            className="h-6 px-1.5 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          >
            <Icon name="chevron-left" size={14} />
            <span>Move to…</span>
          </Button>
        </div>
        <SearchablePicker
          options={folderMoveOptions(moveTargets)}
          searchPlaceholder="Filter folders…"
          listLabel="Destination folders"
          emptyMessage="No folders match"
          filterThreshold={8}
          maxHeightClassName="max-h-64"
          onEscape={() => setMoveViewOpen(false)}
          onArrowLeft={() => setMoveViewOpen(false)}
          onSelect={(option) => {
            closeMenu();
            onMoveToFolder(entry.path, option.id);
          }}
        />
      </div>
    );
  }

  return (
    <>
      {onRenameRow && (
        <DropdownMenuItem onClick={() => { closeMenu(); onRenameRow(entry); }}>
          <Icon name="pencil" size={14} /> Rename
        </DropdownMenuItem>
      )}
      {moveTargets.length > 0 && onMoveToFolder && (
        <DropdownMenuItem closeOnSelect={false} onClick={() => setMoveViewOpen(true)}>
          <Icon name="folder" size={14} /> Move to…
          <Icon name="chevron-right" size={14} className="ml-auto" />
        </DropdownMenuItem>
      )}
      {canDuplicate && onDuplicateRow && (
        <DropdownMenuItem onClick={() => { closeMenu(); onDuplicateRow(entry); }}>
          <Icon name="copy" size={14} /> Duplicate
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => { closeMenu(); openTarget(targetUri, "current"); }}>
        <Icon name={entry.is_folder ? "folder-open" : "file-text"} size={14} /> Open
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => { closeMenu(); openTarget(targetUri, "tab"); }}>
        <Icon name="link-new-tab" size={14} /> Open in new tab
      </DropdownMenuItem>
      {!entry.is_folder && (
        <DropdownMenuItem onClick={() => { closeMenu(); openTarget(targetUri, "split"); }}>
          <Icon name="square-split-horizontal" size={14} /> Open to the right
        </DropdownMenuItem>
      )}
      {onRevealFolder && (
        <DropdownMenuItem
          onClick={() => { closeMenu(); onRevealFolder(entry.is_folder ? entry.path : dirname(entry.path)); }}
        >
          <Icon name="folder-open" size={14} /> Reveal in file explorer
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => { closeMenu(); void navigator.clipboard?.writeText(entry.path); }}>
        <Icon name="copy" size={14} /> Copy path
      </DropdownMenuItem>
      {onDeleteRow && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => { closeMenu(); onDeleteRow(entry); }}
          >
            <Icon name="trash" size={14} /> Delete
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

export function resolveEntryMenuAnchor(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>('[data-entry-menu-trigger="true"]') ?? container;
}

export interface FolderEntryMenuTarget {
  entry: FolderViewEntry;
  anchor: HTMLElement;
}

export interface FolderEntryMenuProps {
  target: FolderEntryMenuTarget | null;
  folderRows: readonly FolderPathRow[];
  onClose: () => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRenameRow?: (entry: FolderViewEntry) => void;
  onDuplicateRow?: (entry: FolderViewEntry) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onDeleteRow?: (entry: FolderViewEntry) => void;
  side?: "top" | "bottom" | "left" | "right";
  sideOffset?: number;
}

export function FolderEntryMenu({
  target,
  folderRows,
  onClose,
  openTarget,
  onRenameRow,
  onDuplicateRow,
  onMoveToFolder,
  onDeleteRow,
  side,
  sideOffset,
}: FolderEntryMenuProps) {
  const services = useViewServices();
  const candidateFolders = buildVaultFolderRows(services.listFolders?.(), folderRows);
  return (
    <DropdownMenu open={target !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {target && (
        <DropdownMenuContent anchor={target.anchor} align="end" side={side} sideOffset={sideOffset}>
          <FolderEntryMenuItems
            key={target.entry.path}
            entry={target.entry}
            folderRows={candidateFolders}
            closeMenu={onClose}
            openTarget={openTarget}
            onRenameRow={onRenameRow}
            onDuplicateRow={onDuplicateRow}
            onMoveToFolder={onMoveToFolder}
            onRevealFolder={
              services.revealFolder ? (folderPath) => services.revealFolder?.(folderPath) : undefined
            }
            onDeleteRow={onDeleteRow}
          />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
}
