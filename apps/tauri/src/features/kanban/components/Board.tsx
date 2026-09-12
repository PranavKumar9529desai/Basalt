/**
 * The board canvas: horizontally scrollable, lanes virtualized with
 * @tanstack/react-virtual (`laneWidth` = the plugin's default 280 px; a
 * lane count of ~10 means the virtualizer is nearly free, but a 50-lane
 * board never pays to render offscreen columns).
 */

import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { KanbanBoard as BoardModel } from "../types";
import { Lane } from "./Lane";

const LANE_WIDTH = 280;

export interface BoardProps {
  board: BoardModel;
  onToggle: (laneIndex: number, entryIndex: number) => void;
  onRename: (laneIndex: number, entryIndex: number, title: string) => void;
  onAddCard: (laneIndex: number, title: string) => void;
}

export function Board({
  board,
  onToggle,
  onRename,
  onAddCard,
}: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: board.lanes.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LANE_WIDTH,
    horizontal: true,
    overscan: 2,
  });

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
              className="absolute inset-y-0"
              style={{ left: 0, width: LANE_WIDTH, transform: `translateX(${vi.start}px)` }}
            >
              <Lane
                lane={lane}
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
    </div>
  );
}