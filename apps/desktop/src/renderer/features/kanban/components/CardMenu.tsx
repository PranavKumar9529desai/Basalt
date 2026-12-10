/**
 * Card hover menu — Archive (move to the board's Archive section) and
 * Delete (permanent removal). Both are pure mutations committed through the
 * board's autosave pipeline.
 */

import { Icon } from "@workspace/ui/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Button } from "@workspace/ui/components/ui/button";

export interface CardMenuProps {
  cardTitle?: string;
  onArchive: () => void;
  onDelete: () => void;
}

export function CardMenu({ cardTitle, onArchive, onDelete }: CardMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="opacity-0 transition-opacity group-hover/card:opacity-100 focus-visible:opacity-100"
            aria-label={cardTitle ? `Card actions for "${cardTitle}"` : "Card actions"}
          >
            <Icon name="dots" className="h-3.5 w-3.5" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onArchive}>
          <Icon name="archive" className="h-3.5 w-3.5" />
          Archive
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          data-agent-confirm={
            cardTitle
              ? `Deletes the card "${cardTitle}" permanently`
              : "Deletes this card permanently"
          }
          onClick={onDelete}
        >
          <Icon name="trash" className="h-3.5 w-3.5" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
