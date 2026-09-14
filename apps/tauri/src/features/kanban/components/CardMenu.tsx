/**
 * Card hover menu — Archive (move to the board's Archive section) and
 * Delete (permanent removal). Both are pure mutations committed through the
 * board's autosave pipeline.
 */

import { IconArchive, IconDots, IconTrash } from "@tabler/icons-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Button } from "@workspace/ui/components/ui/button";

export interface CardMenuProps {
  onArchive: () => void;
  onDelete: () => void;
}

export function CardMenu({ onArchive, onDelete }: CardMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="opacity-0 transition-opacity group-hover:opacity-100"
            aria-label="Card actions"
          >
            <IconDots className="h-3.5 w-3.5" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onArchive}>
          <IconArchive className="h-3.5 w-3.5" />
          Archive
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onDelete}
          className="text-[var(--sat-state-danger)]"
        >
          <IconTrash className="h-3.5 w-3.5" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
