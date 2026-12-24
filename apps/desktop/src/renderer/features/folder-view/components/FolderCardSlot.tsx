/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid cells are CSS-positioned divs; native table elements cannot host the card drag surface */
import { memo } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@workspace/ui/lib/utils";
import type { FolderViewEntry } from "../types";
import { FolderCard } from "./FolderCard";
import { FolderNoteCard } from "./FolderNoteCard";

export interface FolderCardSlotProps {
  entry: FolderViewEntry;
  itemIndex: number;
  cardWidth: number;
  isDragged: boolean;
  isSelected: boolean;
  isDropTarget: boolean;
  isArriving: boolean;
  tabIndex: number;
  onPointerDown: (
    entry: FolderViewEntry,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  onOpenMenu: (entry: FolderViewEntry, anchor: HTMLElement) => void;
  onRefresh: () => Promise<void>;
  onCreateNoteInFolder: (folderPath: string) => void | Promise<void>;
  onContextMenu: (
    entry: FolderViewEntry,
    event: ReactMouseEvent<HTMLElement>,
  ) => void;
}

/**
 * One grid cell of the cards body, memoized so scrolling re-renders only
 * the slots whose entry or state actually changed.
 */
export const FolderCardSlot = memo(function FolderCardSlot({
  entry,
  itemIndex,
  cardWidth,
  isDragged,
  isSelected,
  isDropTarget,
  isArriving,
  tabIndex,
  onPointerDown,
  onOpen,
  onOpenMenu,
  onRefresh,
  onCreateNoteInFolder,
  onContextMenu,
}: FolderCardSlotProps) {
  return (
    <div
      role="gridcell"
      tabIndex={-1}
      aria-selected={isSelected}
      data-grid-card-key={entry.path}
      data-virtual-index={itemIndex}
      data-dragging-card={isDragged ? "true" : undefined}
      data-selected={isSelected ? "true" : undefined}
      onPointerDown={(event) => onPointerDown(entry, event)}
      onContextMenu={(event) => onContextMenu(entry, event)}
      className={cn(
        "relative h-full w-full",
        isDragged &&
          "rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)]/45",
        isSelected &&
          "rounded-[var(--sat-radius-xl)] ring-1 ring-[color-mix(in_oklch,var(--sat-accent-primary)_55%,transparent)]",
      )}
      style={{ aspectRatio: "5 / 6" }}
    >
      <div
        className={cn(
          "h-full w-full",
          isDragged && "pointer-events-none opacity-0",
        )}
      >
        {entry.is_folder ? (
          <FolderCard
            entry={entry}
            cardWidth={cardWidth}
            onOpen={onOpen}
            onOpenMenu={onOpenMenu}
            onRefresh={onRefresh}
            onCreateNoteInFolder={onCreateNoteInFolder}
            isDropTarget={isDropTarget}
            isArriving={isArriving}
            tabIndex={tabIndex}
          />
        ) : (
          <FolderNoteCard
            entry={entry}
            cardWidth={cardWidth}
            onOpen={onOpen}
            onOpenMenu={onOpenMenu}
            tabIndex={tabIndex}
          />
        )}
      </div>
    </div>
  );
});
