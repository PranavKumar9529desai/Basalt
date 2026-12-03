import { useState } from "react";
import { Icon } from "@workspace/ui/components/icons";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@workspace/ui/components/ui/dropdown-menu";
import { basename, dirname, folderUriFor, isBasePath, isMarkdownPath } from "@workspace/utils";
import { canMovePathIntoFolder } from "../lib/gridDrag";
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
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const targetUri = row.is_folder ? folderUriFor(row.path) : row.path;
  const moveTargets = onMoveToFolder
    ? folderRows.filter((folder) =>
        canMovePathIntoFolder(row.path, folder.path, Boolean(row.is_folder)),
      )
    : [];
  const canDuplicate =
    !row.is_folder && isMarkdownPath(row.path) && !isBasePath(row.path) && Boolean(onDuplicateRow);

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
        <>
          <DropdownMenuItem
            closeOnClick={false}
            aria-expanded={moveMenuOpen}
            onClick={() => setMoveMenuOpen((prev) => !prev)}
          >
            <Icon name="folder" size={14} />
            Move to…
            <Icon
              name={moveMenuOpen ? "chevron-down" : "chevron-right"}
              size={14}
              className="ml-auto"
            />
          </DropdownMenuItem>
          {moveMenuOpen &&
            moveTargets.map((folder) => (
              <DropdownMenuItem
                key={folder.path}
                className="pl-6"
                onClick={() => {
                  closeMenu();
                  onMoveToFolder(row.path, folder.path);
                }}
              >
                <Icon name="folder" size={14} />
                {basename(folder.path) || folder.path}
              </DropdownMenuItem>
            ))}
        </>
      )}

      {canDuplicate && onDuplicateRow && (
        <DropdownMenuItem
          onClick={() => {
            closeMenu();
            onDuplicateRow(row);
          }}
        >
          <Icon name="copy" size={14} />
          Duplicate note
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
