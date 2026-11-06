import { cn } from "@workspace/ui/lib/utils";
import {
  WEEKDAY_LABELS,
  type GridDay,
  type MonthGrid as MonthGridModel,
} from "../lib/month-grid";

export interface MonthGridProps {
  grid: MonthGridModel;
  /** Events per `YYYY-MM-DD`. */
  counts: Map<string, number>;
  focusedDay: string | null;
}

/**
 * Read-only month grid: weekday header plus one cell per day with an event
 * density read-out. Pure presentation — the month, counts and focus all arrive
 * pre-computed from `lib/month-grid`.
 */
export function MonthGrid({ grid, counts, focusedDay }: MonthGridProps) {
  return (
    <>
      <div className="grid grid-cols-7 gap-px text-[var(--sat-type-xs)] text-[var(--sat-text-muted)]">
        {WEEKDAY_LABELS.map((label) => (
          <span key={label} className="px-1 py-0.5 text-center">
            {label}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px">
        {grid.weeks.flat().map((cell) => (
          <DayCell
            key={cell.iso}
            cell={cell}
            count={counts.get(cell.iso) ?? 0}
            focused={cell.iso === focusedDay}
          />
        ))}
      </div>
    </>
  );
}

interface DayCellProps {
  cell: GridDay;
  count: number;
  focused: boolean;
}

function DayCell({ cell, count, focused }: DayCellProps) {
  return (
    <div
      className={cn(
        "flex h-7 flex-col items-center justify-center rounded-sm text-[var(--sat-type-xs)] tabular-nums",
        cell.inMonth
          ? "text-[var(--sat-text-secondary)]"
          : "text-[var(--sat-text-muted)]/40",
        count > 0 && cell.inMonth && "bg-[var(--sat-surface-2)]",
        focused &&
          "bg-[var(--sat-accent-primary)]/10 text-[var(--sat-text-primary)] ring-1 ring-[var(--sat-accent-primary)]",
      )}
    >
      <span>{cell.day}</span>
      <span className="flex h-1 items-center gap-px">
        {Array.from({ length: Math.min(count, 3) }).map((_, index) => (
          <span
            // Dots are a density read-out, not entities: positional keys are stable.
            key={index}
            className="size-1 rounded-full bg-[var(--sat-accent-primary)]"
          />
        ))}
      </span>
    </div>
  );
}
