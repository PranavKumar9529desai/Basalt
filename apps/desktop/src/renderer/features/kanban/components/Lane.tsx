/**
 * One lane column: a sortable droppable (the whole column reorders lanes),
 * hosting a vertical SortableContext for its cards. Raw lines remain in the
 * model for byte-preserving writes but do not occupy board space; cards keep
 * their entry indices so mutations still address the original positions.
 */

import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { cn } from "@workspace/ui/lib/utils";
import type { Lane as LaneModel } from "../types";
import { cardId, laneIndexFromId, transformString } from "../lib/dnd";
import { displayTitle } from "../lib/board";
import { AddCardInput } from "./AddCardInput";
import { Card } from "./Card";
import type { CardMenuTarget } from "./CardMenu";
import { ColumnHeader } from "./ColumnHeader";

export interface LaneProps {
  /** Lane dnd id (`lane-<index>`). */
  id: string;
  lane: LaneModel;
  /** Card ids for the sortable context (live-reordered during a drag). */
  cardIds: string[];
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
  const {
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    attributes,
    listeners,
  } = useSortable({
    id,
    data: { type: "lane" },
  });
  const isOver = overLaneId === id;

  return (
    <section
      ref={setNodeRef}
      style={{
        width: laneWidth,
        transform: transformString(transform),
        transition,
      }}
      className={cn(
        "group flex h-full shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]",
        isDragging && "relative z-10 opacity-40",
        isOver && "ring-2 ring-inset ring-[var(--sat-accent-fill)]",
      )}
    >
      <div
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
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
        <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-1.5">
            {lane.entries.map((entry, entryIndex) =>
              typeof entry === "string" ? null : (
                <Card
                  key={cardId(entry, laneIndex, entryIndex)}
                  id={cardId(entry, laneIndex, entryIndex)}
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
              ),
            )}
          </div>
        </SortableContext>
      </div>
      <AddCardInput laneTitle={lane.title} onAdd={onAddCard} />
    </section>
  );
}
