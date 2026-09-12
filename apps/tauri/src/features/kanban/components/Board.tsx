/**
 * The board canvas: horizontally scrollable, lanes virtualized with
 * @tanstack/react-virtual (`laneWidth` = the plugin's default 280 px; a
 * lane count of ~10 means the virtualizer is nearly free, but a 50-lane
 * board never pays to render offscreen columns).
 *
 * DnD: a lane-reorder drop snaps a 2px accent bar to the target lane's left
 * edge, and the drag ghost floats above everything via a portal.
 */

import { useRef } from "react";
import { createPortal } from "react-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { KanbanBoard as BoardModel } from "../types";
import type { KanbanDnd } from "../lib/dnd";
import { Lane } from "./Lane";

const LANE_WIDTH = 280;

export interface BoardProps {
  board: BoardModel;
  onToggle: (laneIndex: number, entryIndex: number) => void;
  onRename: (laneIndex: number, entryIndex: number, title: string) => void;
  onAddCard: (laneIndex: number, title: string) => void;
  dnd: KanbanDnd;
}

export function Board({
  board,
  onToggle,
  onRename,
  onAddCard,
  dnd,
}: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: board.lanes.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LANE_WIDTH,
    horizontal: true,
    overscan: 2,
  });

  const draggingEntry =
    dnd.drag?.kind === "card"
      ? { laneIndex: dnd.drag.fromLane, entryIndex: dnd.drag.fromEntry }
      : null;
  const laneDrop =
    dnd.indicator?.kind === "lane" ? dnd.indicator.laneIndex : null;

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-x-auto overflow-y-hidden bg-[var(--sat-surface-1,#121110)]"
    >
      <div
        className="relative"
        style={{ width: virtualizer.getTotalSize(), height: "100%" }}
      >
        {virtualizer.getVirtualItems().map((vi) => {
          const laneIndex = vi.index;
          const lane = board.lanes[laneIndex];
          return (
            <div
              key={laneIndex}
              className={`absolute inset-y-0 ${laneDrop === laneIndex ? "ring-2 ring-inset ring-[var(--sat-accent-primary)]" : ""}`}
              style={{ left: 0, width: LANE_WIDTH, transform: `translateX(${vi.start}px)` }}
            >
              <Lane
                laneIndex={laneIndex}
                lane={lane}
                draggingEntry={
                  draggingEntry?.laneIndex === laneIndex
                    ? draggingEntry.entryIndex
                    : null
                }
                indicator={dnd.indicator}
                cardHandlers={(entryIndex) =>
                  dnd.cardHandlers(laneIndex, entryIndex)
                }
                laneHeaderHandlers={dnd.laneHeaderHandlers(laneIndex)}
                onToggle={(entryIndex) => onToggle(laneIndex, entryIndex)}
                onRename={(entryIndex, title) =>
                  onRename(laneIndex, entryIndex, title)
                }
                onAddCard={(title) => onAddCard(laneIndex, title)}
              />
            </div>
          );
        })}
      </div>

      {dnd.ghost &&
        createPortal(
          <div
            className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[120%] whitespace-nowrap rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2,#1e1c1a)] px-2.5 py-1.5 text-[13px] text-[var(--sat-text-primary)] shadow-lg"
            style={{ left: dnd.ghost.x, top: dnd.ghost.y }}
          >
            {dnd.ghost.label}
          </div>,
          document.body,
        )}
    </div>
  );
}