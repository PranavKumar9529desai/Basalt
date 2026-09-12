/**
 * Lane header: title (with the WIP count chip). The whole header is the
 * lane-reorder drag handle (ADR-050 §2.5 pointer-session fallback).
 */

import { cardCount } from "../lib/board";
import type { LaneDragHandlers } from "../lib/dnd";
import type { Lane as LaneModel } from "../types";

export interface ColumnHeaderProps {
  lane: LaneModel;
  dragHandlers?: LaneDragHandlers;
}

export function ColumnHeader({ lane, dragHandlers }: ColumnHeaderProps) {
  const count = cardCount(lane.entries);
  const limit = lane.wip_limit;

  return (
    <div
      {...(dragHandlers ?? {})}
      className="flex h-9 shrink-0 cursor-grab items-center gap-2 border-b border-[var(--sat-layout-border)] px-3 active:cursor-grabbing"
    >
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--sat-text-primary)]">
        {lane.title}
      </span>
      <span className="shrink-0 rounded-full bg-[var(--sat-surface-2,#ffffff12)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--sat-text-secondary)]">
        {count}
        {limit != null ? `/${limit}` : ""}
      </span>
    </div>
  );
}