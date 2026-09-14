/**
 * The board canvas: horizontally scrollable lanes wrapped in the DndContext
 * that powers card/lane drag-and-drop (@dnd-kit multiple containers). Lanes
 * sort in a horizontal SortableContext; each lane owns its vertical card
 * SortableContext. The DragOverlay renders the lifted card/column preview —
 * the original element stays in the layout (dimmed), so a drag never
 * "disappears" a card.
 */

import { useRef } from "react";
import { DndContext, DragOverlay } from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { KanbanBoard as BoardModel } from "../types";
import { laneIndexFromId } from "../lib/dnd";
import type { KanbanDnd } from "../hooks/useKanbanDnd";
import { CardPreview } from "./CardPreview";
import { Lane } from "./Lane";
import { LanePreview } from "./LanePreview";

export interface BoardProps {
  board: BoardModel;
  onToggle: (laneIndex: number, entryIndex: number) => void;
  onRename: (laneIndex: number, entryIndex: number, title: string) => void;
  onAddCard: (laneIndex: number, title: string) => void;
  onArchiveCard: (laneIndex: number, entryIndex: number) => void;
  onDeleteCard: (laneIndex: number, entryIndex: number) => void;
  dnd: KanbanDnd;
  laneWidth: number;
  hideDates: boolean;
  hideTags: boolean;
}

export function Board({
  board,
  onToggle,
  onRename,
  onAddCard,
  onArchiveCard,
  onDeleteCard,
  dnd,
  laneWidth,
  hideDates,
  hideTags,
}: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const overlay =
    dnd.activeDrag?.kind === "card" ? (
      <CardPreview
        card={dnd.activeDrag.card}
        hideDates={hideDates}
        hideTags={hideTags}
      />
    ) : dnd.activeDrag?.kind === "lane" ? (
      <LanePreview lane={dnd.activeDrag.lane} />
    ) : null;

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-x-auto overflow-y-hidden bg-[var(--sat-surface-1,#121110)]"
    >
      <DndContext sensors={dnd.sensors} {...dnd.dndProps}>
        <SortableContext
          items={dnd.items.lanes}
          strategy={horizontalListSortingStrategy}
        >
          <div className="mx-auto flex h-full w-max justify-center border-l border-t border-[var(--sat-layout-border)]">
            {dnd.items.lanes.map((id) => {
              const laneIndex = laneIndexFromId(id);
              const lane = board.lanes[laneIndex];
              if (!lane) return null;
              return (
                <Lane
                  key={id}
                  id={id}
                  lane={lane}
                  cardIds={dnd.items.cards[id] ?? []}
                  overLaneId={dnd.overLaneId}
                  hideDates={hideDates}
                  hideTags={hideTags}
                  laneWidth={laneWidth}
                  onToggle={(entryIndex) => onToggle(laneIndex, entryIndex)}
                  onRename={(entryIndex, title) =>
                    onRename(laneIndex, entryIndex, title)
                  }
                  onAddCard={(title) => onAddCard(laneIndex, title)}
                  onArchiveCard={(entryIndex) =>
                    onArchiveCard(laneIndex, entryIndex)
                  }
                  onDeleteCard={(entryIndex) =>
                    onDeleteCard(laneIndex, entryIndex)
                  }
                />
              );
            })}
          </div>
        </SortableContext>
        <DragOverlay dropAnimation={null} zIndex={50}>
          {overlay}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
