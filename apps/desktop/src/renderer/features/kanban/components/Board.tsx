/**
 * The board canvas: horizontally scrollable lanes wrapped in the DndContext
 * that powers card/lane drag-and-drop (@dnd-kit multiple containers). Lanes
 * sort in a horizontal SortableContext; each lane owns its vertical card
 * SortableContext. The DragOverlay renders the lifted card/column preview —
 * the original element stays in the layout (dimmed), so a drag never
 * "disappears" a card. A trailing "+ New lane" affordance appends lanes;
 * on add the strip smooth-scrolls to reveal it.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { DndContext, DragOverlay } from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { KanbanBoard as BoardModel } from "../types";
import { laneIndexFromId } from "../lib/dnd";
import type { KanbanDnd } from "../hooks/useKanbanDnd";
import { AddLane } from "./AddLane";
import { CardMenu, type CardMenuTarget } from "./CardMenu";
import { CardPreview } from "./CardPreview";
import { Lane } from "./Lane";
import { LanePreview } from "./LanePreview";

export interface BoardProps {
  board: BoardModel;
  onToggle: (laneIndex: number, entryIndex: number) => void;
  onRename: (laneIndex: number, entryIndex: number, title: string) => void;
  onRenameLane: (laneIndex: number, title: string) => void;
  onAddCard: (laneIndex: number, title: string) => void;
  onAddLane: (title: string) => void;
  onRemoveLane: (laneIndex: number) => void;
  /** Index of a just-created lane: its header opens in edit mode. */
  freshLaneIndex: number | null;
  /** Clear the fresh-lane flag once the new lane has been revealed. */
  onFreshConsumed: () => void;
  onArchiveCard: (laneIndex: number, entryIndex: number) => void;
  onDeleteCard: (laneIndex: number, entryIndex: number) => void;
  dnd: KanbanDnd;
  laneWidth: number;
  hideDates: boolean;
  hideTags: boolean;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}
export function Board({
  board,
  onToggle,
  onRename,
  onRenameLane,
  onAddCard,
  onAddLane,
  onRemoveLane,
  freshLaneIndex,
  onFreshConsumed,
  onArchiveCard,
  onDeleteCard,
  dnd,
  laneWidth,
  hideDates,
  hideTags,
  containerRef,
}: BoardProps) {
  const internalScrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = containerRef ?? internalScrollRef;
  const [menuTarget, setMenuTarget] = useState<CardMenuTarget | null>(null);
  const closeMenu = useCallback(() => setMenuTarget(null), []);

  // A drag starting under an open menu would leave the anchor stale.
  useEffect(() => {
    if (dnd.activeDrag) setMenuTarget(null);
  }, [dnd.activeDrag]);

  // New lane extends the w-max strip past the viewport edge — reveal it,
  // then clear the flag so a later rename doesn't reopen the editor.
  useEffect(() => {
    if (freshLaneIndex == null) return;
    const el = activeRef.current;
    if (el) {
      el.scrollTo({
        left: el.scrollWidth,
        behavior: "smooth",
      });
    }
    onFreshConsumed();
  }, [freshLaneIndex, board.lanes.length, onFreshConsumed, activeRef]);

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
      ref={activeRef}
      className="h-full min-h-0 overflow-x-auto overflow-y-hidden bg-[var(--sat-surface-1)]"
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
                  onRenameLane={onRenameLane}
                  onRemoveLane={() => onRemoveLane(laneIndex)}
                  autoEditLane={laneIndex === freshLaneIndex}
                  onAddCard={(title) => onAddCard(laneIndex, title)}
                  onOpenCardMenu={setMenuTarget}
                />
              );
            })}
            <AddLane onAdd={onAddLane} laneWidth={laneWidth} />
          </div>
        </SortableContext>
        <DragOverlay dropAnimation={null} zIndex={50}>
          {overlay}
        </DragOverlay>
        <CardMenu
          target={menuTarget}
          onClose={closeMenu}
          onArchive={onArchiveCard}
          onDelete={onDeleteCard}
        />
      </DndContext>
    </div>
  );
}
