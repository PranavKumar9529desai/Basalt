import type { ComponentProps } from "react";
import type { DayButton } from "react-day-picker";
import {
  Calendar,
  CalendarDayButton,
} from "@workspace/ui/components/ui/calendar";
import type { DayActivity } from "./types";

/**
 * Week-start integer (0=Sun..6=Sat). Matches react-day-picker's prop type.
 */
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

/** Stable `YYYY-MM-DD` key for a date (matches the Rust key format). */
function isoKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Renders a day cell with activity dots underneath the day number.
 * The number stays a plain text node so the shadcn day button's marker
 * styles (`[&>span]`) only touch the dots row.
 */
function CalendarDockDay({
  className,
  day,
  modifiers,
  activity,
  ...props
}: ComponentProps<typeof DayButton> & {
  activity?: DayActivity;
}) {
  return (
    <CalendarDayButton
      className={className}
      day={day}
      modifiers={modifiers}
      {...props}
    >
      {day.date.getDate()}
      {activity?.exists && (
        <span className="flex items-center justify-center gap-1">
          {activity.word_count > 0 && (
            <span
              className="size-1 rounded-full bg-[var(--sat-state-success)]"
              title={`${activity.word_count} words`}
            />
          )}
          {activity.unfinished_tasks > 0 && (
            <span
              className="size-1 rounded-full bg-[var(--sat-state-warning)]"
              title={`${activity.unfinished_tasks} unfinished tasks`}
            />
          )}
        </span>
      )}
    </CalendarDayButton>
  );
}

export interface CalendarDockProps {
  year: number;
  month: number; // 1-12
  /** Activity per `YYYY-MM-DD`, from the Rust calendar_activity scan. */
  activityMap: Record<string, DayActivity>;
  weekStartsOn: WeekStartsOn;
  showWeekNumbers: boolean;
  /** Month navigated internally (DayPicker chevrons/keyboard) → sync state. */
  onMonthChange: (year: number, month: number) => void;
  /** Open (or create) the daily note for a clicked date. */
  onSelectDay: (date: Date) => void;
}

/**
 * CalendarDock — the right sidebar's calendar view (Obsidian Calendar
 * plugin parity). Thin wrapper over the shadcn Calendar: default chrome
 * (built-in chevron nav + month caption), activity dots per day; clicking
 * a day opens/creates its daily note.
 *
 * Presentational: all data + actions arrive as props from the shared
 * useCalendar orchestration hook (ADR-018 wiring).
 */
export function CalendarDock({
  year,
  month,
  activityMap,
  weekStartsOn,
  showWeekNumbers,
  onMonthChange,
  onSelectDay,
}: CalendarDockProps) {
  const selectedMonth = new Date(year, month - 1, 1);

  return (
    <div className="flex h-full flex-col overflow-y-auto p-2">
      <Calendar
        mode="single"
        month={selectedMonth}
        onMonthChange={(m) => onMonthChange(m.getFullYear(), m.getMonth() + 1)}
        onSelect={(day) => {
          if (day) onSelectDay(day);
        }}
        selected={undefined}
        showWeekNumber={showWeekNumbers}
        weekStartsOn={weekStartsOn}
        components={{
          DayButton: (props) => (
            <CalendarDockDay
              {...props}
              activity={activityMap[isoKey(props.day.date)]}
            />
          ),
        }}
      />
    </div>
  );
}