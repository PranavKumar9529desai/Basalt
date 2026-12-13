/**
 * One lane column: the whole column reorders lanes by its header drag
 * handle; the card list below reorders through the board's pointer drag.
 * Raw lines remain in the model for byte-preserving writes but do not
 * occupy board space; cards keep their entry indices so mutations still
 * address the original positions.
 */

import { cn } from "@workspace/ui/lib/utils";
import type { Lane as LaneModel } from "../types";
import { cardId, laneIndexFromId } from "../lib/dnd";
import { displayTitle } from "../lib/board";
import { AddCardInput } from "./AddCardInput";
import { Card } from "./Card";
import type { CardMenuTarget } from "./CardMenu";
import { ColumnHeader } from "./ColumnHeader";

export interface LaneProps {
  /** Lane dnd id (`lane-<index>`). */
  id: string;
  lane: LaneModel;
  /** Card ids in live drag order (cards render from the lane model). */
  cardIds: string[];
  /** Pointer-drag activator for the lane header (board-owned gesture). */
  onLaneDragPointerDown?: (event: React.PointerEvent) => void;
  /** Pointer-drag activator factory for cards (board-owned gesture). */
  onCardDragPointerDown?: (
    cardId: string,
  ) => (event: React.PointerEvent) => void;
  /** Id of the card being dragged, if any (hit-tested drop ring). */
  draggingCardId?: string | null;
  /** Card currently under the pointer during a drag, if any. */
  overCardId?: string | null;
  /** Id of the lane being dragged, if any (dims in place). */
  draggingLaneId?: string | null;
  /** Lane id under the pointer — highlights this column while a card is
   * dragged over any of its cards (the column's own `isOver` only fires
   * when the lane itself is the collision target). */
  overLaneId: string | null;
  onToggle: (entryIndex: number) => void;
  onRename: (entryIndex: number, title: string) => void;
  onRenameLane: (laneIndex: number, title: string) => void;
  onRemoveLane: () => void;
  /** Open the header editor on mount (just-created lane). */
  autoEditLane?: boolean;
  onAddCard: (title: string) => void;
  onOpenCardMenu: (target: CardMenuTarget) => void;
  hideDates: boolean;
  hideTags: boolean;
  laneWidth: number;
}

export function Lane({
  id,
  lane,
  cardIds,
  onLaneDragPointerDown,
  onCardDragPointerDown,
  draggingCardId = null,
  overCardId = null,
  draggingLaneId = null,
  overLaneId,
  onToggle,
  onRename,
  onRenameLane,
  onRemoveLane,
  autoEditLane,
  onAddCard,
  onOpenCardMenu,
  hideDates,
  hideTags,
  laneWidth,
}: LaneProps) {
  const laneIndex = laneIndexFromId(id);
  const isDragging = draggingLaneId === id;
  const isOver = overLaneId === id && draggingCardId !== null;
  // Live drag order: during a drag `cardIds` carries the reordered layout;
  // outside a drag it mirrors the lane model order.
  const entryByCardId = new Map<
    string,
    { entry: Exclude<LaneModel["entries"][number], string>; entryIndex: number }
  >();
  lane.entries.forEach((entry, entryIndex) => {
    if (typeof entry !== "string") {
      entryByCardId.set(cardId(entry, laneIndex, entryIndex), {
        entry,
        entryIndex,
      });
    }
  });
  const orderedEntries = cardIds.flatMap((cid) => {
    const found = entryByCardId.get(cid);
    return found ? [found] : [];
  });

  return (
    <section
      data-kanban-lane-id={id}
      style={{
        width: laneWidth,
      }}
      className={cn(
        "group flex h-full shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]",
        isDragging && "relative z-10 opacity-40",
        isOver && "ring-2 ring-inset ring-[var(--sat-accent-fill)]",
      )}
    >
      <div
        onPointerDown={onLaneDragPointerDown}
        className="shrink-0 cursor-grab active:cursor-grabbing"
      >
        <ColumnHeader
          lane={lane}
          laneIndex={laneIndex}
          onRenameLane={onRenameLane}
          onRemoveLane={onRemoveLane}
          autoEdit={autoEditLane}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <div className="flex flex-col gap-1.5">
          {orderedEntries.map(({ entry, entryIndex }) => {
            const cid = cardId(entry, laneIndex, entryIndex);
            return (
              <Card
                key={cid}
                id={cid}
                isDragging={draggingCardId === cid}
                isOver={overCardId === cid}
                onDragPointerDown={onCardDragPointerDown?.(cid)}
                card={entry}
                hideDates={hideDates}
                hideTags={hideTags}
                onToggle={() => onToggle(entryIndex)}
                onRename={(title) => onRename(entryIndex, title)}
                onOpenMenu={(anchor) =>
                  onOpenCardMenu({
                    cardId: cardId(entry, laneIndex, entryIndex),
                    laneIndex,
                    entryIndex,
                    anchor,
                    cardTitle: displayTitle(entry),
                  })
                }
              />
            );
          })}
        </div>
      </div>
      <AddCardInput laneTitle={lane.title} onAdd={onAddCard} />
    </section>
  );
}
