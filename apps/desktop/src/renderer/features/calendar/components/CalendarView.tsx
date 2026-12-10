import { memo } from "react";
import {
  Calendar,
  type CalendarClassNames,
} from "@workspace/ui/components/ui/calendar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import type { DayActivity } from "../types";

/** Week-start integer (0=Sun..6=Sat). */
export type WeekStartsOn = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Resolve the week-start integer from the user setting or the system
 * locale's first day of week (Intl.Locale#weekInfo, modern runtimes).
 * Pure helper — no cross-feature imports.
 */
export function resolveWeekStart(
  setting: string,
  localeCode: string,
): WeekStartsOn {
  if (setting !== "auto" && setting !== "") {
    const n = Number(setting);
    if (!Number.isNaN(n) && n >= 0 && n <= 6) return n as WeekStartsOn;
  }
  // Locale-aware: Intl.Locale#weekInfo — firstDay is 1-7 (TS 5.9 lacks the
  // type; cast through an interface).
  try {
    type WeekInfoLocale = Intl.Locale & { weekInfo?: { firstDay: number } };
    const info = (new Intl.Locale(localeCode ?? "en") as WeekInfoLocale)
      .weekInfo;
    return info ? ((info.firstDay % 7) as WeekStartsOn) : 1;
  } catch {
    return 1; // Monday fallback
  }
}

/** `YYYY-MM-DD` → local midnight. The calendar seam is ISO strings; this
 *  feature's callers hold `Date`s, so conversion stays at this boundary. */
function isoToLocalDate(iso: string): Date {
  return new Date(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1,
    Number(iso.slice(8, 10)),
  );
}

export interface CalendarViewProps {
  year: number;
  month: number; // 1-12
  /** Activity per `YYYY-MM-DD`, from the Rust calendar_activity scan. */
  activityMap: Record<string, DayActivity | undefined>;
  weekStartsOn: WeekStartsOn;
  showWeekNumbers: boolean;
  /** Month navigated internally (chevrons/keyboard) → sync state. */
  onMonthChange: (year: number, month: number) => void;
  /** Open (or create) the daily note for a clicked date. */
  onSelectDay: (date: Date) => void;
  /** Open (or create) the weekly periodic note for a clicked week-number. */
  onSelectWeek?: (weekStart: Date) => void;
}

const CALENDAR_CLASS_NAMES: CalendarClassNames = {
  root: "w-full",
  heading:
    "h-7 sat-type-compact font-semibold text-[var(--sat-text-primary)] px-7",
  previous:
    "size-6 p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
  next: "size-6 p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
  weekday: "font-normal uppercase sat-type-micro text-[var(--sat-text-muted)]",
  weekNumber: "sat-type-micro text-[var(--sat-text-muted)] opacity-60",
  weekNumberHeader: "sat-type-micro font-semibold text-[var(--sat-text-muted)]",
};

/**
 * CalendarView — the right dock's calendar view (Obsidian Calendar
 * plugin parity). Presentational: all data + actions arrive as props from
 * the shared useCalendar orchestration hook (ADR-011 wiring).
 * Clicking a day opens/creates its daily note; no day stays selected.
 */
export const CalendarView = memo(function CalendarView({
  year,
  month,
  activityMap,
  weekStartsOn,
  showWeekNumbers,
  onMonthChange,
  onSelectDay,
  onSelectWeek,
}: CalendarViewProps) {
  const monthIso = `${year}-${String(month).padStart(2, "0")}`;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--sat-surface-2)] p-2">
      <Calendar
        mode="single"
        value={null}
        onValueChange={(next) => {
          if (typeof next === "string" && next !== "") {
            onSelectDay(isoToLocalDate(next));
          }
        }}
        month={monthIso}
        onMonthChange={(next) => {
          onMonthChange(Number(next.slice(0, 4)), Number(next.slice(5, 7)));
        }}
        weekStartsOn={weekStartsOn}
        showWeekNumbers={showWeekNumbers}
        onWeekSelect={
          onSelectWeek
            ? (weekStart) => onSelectWeek(isoToLocalDate(weekStart))
            : undefined
        }
        renderDayContent={(day) => {
          const activity = activityMap[day.date];
          if (!activity?.exists) return null;
          const parts: string[] = [];
          if (activity.word_count > 0)
            parts.push(`${activity.word_count} words`);
          if (activity.unfinished_tasks > 0)
            parts.push(`${activity.unfinished_tasks} unfinished tasks`);
          if (parts.length === 0) return null;
          return (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="mt-0.5 flex items-center justify-center gap-0.5">
                    {activity.word_count > 0 && (
                      <span className="size-1 rounded-full bg-[var(--sat-state-success)]" />
                    )}
                    {activity.unfinished_tasks > 0 && (
                      <span className="size-1 rounded-full bg-[var(--sat-state-warning)]" />
                    )}
                  </span>
                }
              />
              <TooltipContent>{parts.join(" · ")}</TooltipContent>
            </Tooltip>
          );
        }}
        className="w-full p-0 [--cell-size:1.625rem] [--cell-radius:var(--sat-radius-sm)]"
        classNames={CALENDAR_CLASS_NAMES}
      />
    </div>
  );
});
