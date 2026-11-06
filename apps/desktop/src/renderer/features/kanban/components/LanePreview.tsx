/**
 * DragOverlay preview for a lane being dragged: the header chrome (title +
 * WIP count) on a column-shaped skeleton.
 */

import { cardCount } from "../lib/board";
import type { Lane as LaneModel } from "../types";

export interface LanePreviewProps {
  lane: LaneModel;
}

export function LanePreview({ lane }: LanePreviewProps) {
  const count = cardCount(lane.entries);
  return (
    <div className="w-72 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-3 shadow-xl">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[var(--sat-type-lg)] font-medium text-[var(--sat-text-primary)]">
          {lane.title}
        </span>
        <span className="shrink-0 rounded-full bg-[var(--sat-surface-2)] px-1.5 py-0.5 text-[var(--sat-type-sm)] tabular-nums text-[var(--sat-text-secondary)]">
          {count}
        </span>
      </div>
    </div>
  );
}
