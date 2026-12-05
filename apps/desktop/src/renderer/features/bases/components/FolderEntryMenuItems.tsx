import { FilterablePicker } from "@workspace/ui/components/filterable-picker";
import { Icon } from "@workspace/ui/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { dirname, folderUriFor } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { folderMoveOptions, resolveMoveTargets } from "../lib/folderMove";
import type { BaseRow } from "../types";

export interface FolderEntryMenuItemsProps {
  row: BaseRow;
  folderRows: readonly BaseRow[];
  closeMenu: () => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRenameRow?: (row: BaseRow) => void;
  onDuplicateRow?: (row: BaseRow) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onRevealFolder?: (folderPath: string) => void;
  onDeleteRow?: (row: BaseRow) => void;
}

/** Shared card and row action items for a `folder base` entry menu. */
export function FolderEntryMenuItems({
  row,
  folderRows,
  closeMenu,
  openTarget,
  onRenameRow,
  onDuplicateRow,
  onMoveToFolder,
  onRevealFolder,
  onDeleteRow,
}: FolderEntryMenuItemsProps) {
  const targetUri = row.is_folder ? folderUriFor(row.path) : row.path;
  const moveTargets = onMoveToFolder
    ? resolveMoveTargets([row], folderRows)
    : [];
  const canDuplicate = !row.is_folder && Boolean(onDuplicateRow);

  return (
    <>
      {onRenameRow && (
        <DropdownMenuItem
          onClick={() => {
            closeMenu();
            onRenameRow(row);
          }}
        >
          <Icon name="pencil" size={14} />
          Rename
        </DropdownMenuItem>
      )}

      {moveTargets.length > 0 && onMoveToFolder && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger openOnHover={false}>
            <Icon name="folder" size={14} />
            Move to…
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="p-1.5">
            <FilterablePicker
              options={folderMoveOptions(moveTargets)}
              searchPlaceholder="Filter folders…"
              emptyMessage="No folders match"
              onSelect={(option) => {
                closeMenu();
                onMoveToFolder(row.path, option.id);
              }}
            />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}

      {canDuplicate && onDuplicateRow && (
        <DropdownMenuItem
          onClick={() => {
            closeMenu();
            onDuplicateRow(row);
          }}
        >
          <Icon name="copy" size={14} />
          Duplicate
        </DropdownMenuItem>
      )}

      <DropdownMenuSeparator />

      <DropdownMenuItem
        onClick={() => {
          closeMenu();
          openTarget(targetUri, "current");
        }}
      >
        <Icon name={row.is_folder ? "folder-open" : "file-text"} size={14} />
        Open
      </DropdownMenuItem>

      <DropdownMenuItem
        onClick={() => {
          closeMenu();
          openTarget(targetUri, "tab");
        }}
      >
        <Icon name="link-new-tab" size={14} />
        Open in new tab
      </DropdownMenuItem>

      {!row.is_folder && (
        <DropdownMenuItem
          onClick={() => {
            closeMenu();
            openTarget(targetUri, "split");
          }}
        >
          <Icon name="square-split-horizontal" size={14} />
          Open to the right
        </DropdownMenuItem>
      )}

      {onRevealFolder && (
        <DropdownMenuItem
          onClick={() => {
            closeMenu();
            onRevealFolder(row.is_folder ? row.path : dirname(row.path));
          }}
        >
          <Icon name="folder-open" size={14} />
          Reveal in file explorer
        </DropdownMenuItem>
      )}

      <DropdownMenuItem
        onClick={() => {
          closeMenu();
          void navigator.clipboard?.writeText(row.path);
        }}
      >
        <Icon name="copy" size={14} />
        Copy path
      </DropdownMenuItem>

      {onDeleteRow && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              closeMenu();
              onDeleteRow(row);
            }}
          >
            <Icon name="trash" size={14} />
            Delete
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

export interface FolderEntryMenuTarget {
  row: BaseRow;
  anchor: HTMLElement;
}

export interface FolderEntryMenuProps {
  target: FolderEntryMenuTarget | null;
  folderRows: readonly BaseRow[];
  onClose: () => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRenameRow?: (row: BaseRow) => void;
  onDuplicateRow?: (row: BaseRow) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onDeleteRow?: (row: BaseRow) => void;
  side?: "top" | "bottom" | "left" | "right";
  sideOffset?: number;
}

/** Shared entry dropdown menu shell for both `CardsBody` and `ListBody`. */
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

  return (
    <DropdownMenu
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {target && (
        <DropdownMenuContent
          anchor={target.anchor}
          align="end"
          side={side}
          sideOffset={sideOffset}
        >
          <FolderEntryMenuItems
            key={target.row.path}
            row={target.row}
            folderRows={folderRows}
            closeMenu={onClose}
            openTarget={openTarget}
            onRenameRow={onRenameRow}
            onDuplicateRow={onDuplicateRow}
            onMoveToFolder={onMoveToFolder}
            onRevealFolder={
              services.revealFolder
                ? (folderPath) => services.revealFolder?.(folderPath)
                : undefined
            }
            onDeleteRow={onDeleteRow}
          />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
}
