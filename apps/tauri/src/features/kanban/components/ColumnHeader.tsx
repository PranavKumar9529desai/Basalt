/**
 * Lane header: title (with the WIP count chip) and the add-card affordance
 * is the sibling `AddCardInput` below the header inside the lane column.
 */

import { cardCount } from "../lib/board";
import type { Lane as LaneModel } from "../types";

export interface ColumnHeaderProps {
  lane: LaneModel;
}

export function ColumnHeader({ lane }: ColumnHeaderProps) {
  const count = cardCount(lane.entries);
  const limit = lane.wip_limit;

  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-3">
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