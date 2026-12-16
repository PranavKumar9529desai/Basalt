/**
 * Board-level card menu shell: one dropdown for the whole board, anchored at
 * the hover trigger of the card that opened it. Archive and Delete are pure
 * mutations committed through the board's autosave pipeline; the menu closes
 * before the mutation runs because archiving unmounts the anchor.
 */

import { Icon } from "@workspace/ui/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@workspace/ui/components/ui/dropdown-menu";

export interface CardMenuTarget {
  cardId: string;
  laneIndex: number;
  entryIndex: number;
  anchor: HTMLElement;
  cardTitle?: string;
}

export interface CardMenuProps {
  target: CardMenuTarget | null;
  onClose: () => void;
  onArchive: (laneIndex: number, entryIndex: number) => void;
  onDelete: (laneIndex: number, entryIndex: number) => void;
}

export function CardMenu({
  target,
  onClose,
  onArchive,
  onDelete,
}: CardMenuProps) {
  return (
    <DropdownMenu
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {target && (
        <DropdownMenuContent anchor={target.anchor} align="end">
          <DropdownMenuItem
            onClick={() => {
              onClose();
              onArchive(target.laneIndex, target.entryIndex);
            }}
          >
            <Icon name="archive" className="h-3.5 w-3.5" />
            Archive
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            data-agent-confirm={
              target.cardTitle
                ? `Deletes the card "${target.cardTitle}" permanently`
                : "Deletes this card permanently"
            }
            onClick={() => {
              onClose();
              onDelete(target.laneIndex, target.entryIndex);
            }}
          >
            <Icon name="trash" className="h-3.5 w-3.5" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
}
