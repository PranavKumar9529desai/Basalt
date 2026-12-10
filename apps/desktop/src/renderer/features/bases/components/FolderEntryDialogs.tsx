import { useEffect, useRef } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import type { BaseRow } from "../types";

export type FolderEntryDialogState =
  | {
      kind: "rename";
      row: BaseRow;
      currentName: string;
      value: string;
    }
  | {
      kind: "confirm-delete";
      title: string;
      description: string;
      paths: string[];
      singleRow?: BaseRow;
    }
  | null;

interface FolderEntryDialogsProps {
  dialog: FolderEntryDialogState;
  onRenameValueChange: (value: string) => void;
  onSubmitRename: () => void;
  onConfirmDelete: () => void;
  onClose: () => void;
}

/** Rename and non-empty-folder delete confirmation dialogs for folder entries. */
export function FolderEntryDialogs({
  dialog,
  onRenameValueChange,
  onSubmitRename,
  onConfirmDelete,
  onClose,
}: FolderEntryDialogsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const renameTargetPath = dialog?.kind === "rename" ? dialog.row.path : null;

  useEffect(() => {
    if (!renameTargetPath) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [renameTargetPath]);

  return (
    <Dialog
      open={dialog !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        {dialog?.kind === "rename" && (
          <>
            <DialogHeader>
              <DialogTitle>Rename</DialogTitle>
              <DialogDescription>
                Enter a new name for “{dialog.currentName}”.
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                onSubmitRename();
              }}
              className="flex flex-col gap-4"
            >
              <Input
                ref={inputRef}
                aria-label="New name"
                value={dialog.value}
                onChange={(event) => onRenameValueChange(event.target.value)}
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!dialog.value.trim()}>
                  Rename
                </Button>
              </DialogFooter>
            </form>
          </>
        )}

        {dialog?.kind === "confirm-delete" && (
          <>
            <DialogHeader>
              <DialogTitle>{dialog.title}</DialogTitle>
              <DialogDescription>{dialog.description}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-agent-confirm={dialog.description}
                onClick={onConfirmDelete}
              >
                Delete
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
