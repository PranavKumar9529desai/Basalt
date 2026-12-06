import { useCallback } from "react";
import {
  CalendarView as CalendarGrid,
  resolveWeekStart,
} from "../../features/calendar";
import { useCalendar, openPeriodicNoteAt } from "../../shared";
import { openNote } from "../../shared/actions/workspaceActions";
import { useSetting } from "../../features/settings";

/**
 * Calendar view — the right dock's registered view.
 * Shell glue only (ADR-011 view registry pattern): pulls the workspace
 * `openNote` seam + the shared useCalendar orchestration hook, then hands
 * a fully presentational CalendarView.
 */
export function CalendarView() {
  const calendar = useCalendar(openNote);

  const weekStartSetting = useSetting("calendarWeekStart");
  const showWeekNumbers = useSetting("calendarShowWeekNumbers");
  const { setYear, setMonth, openDate } = calendar;

  const handleMonthChange = useCallback(
    (y: number, m: number) => {
      setYear(y);
      setMonth(m);
    },
    [setYear, setMonth],
  );
  const handleSelectDay = useCallback(
    (date: Date) => void openDate(date),
    [openDate],
  );
  const handleSelectWeek = useCallback(
    (weekStart: Date) => void openPeriodicNoteAt("weekly", weekStart, openNote),
    [],
  );

  return (
    <CalendarGrid
      year={calendar.year}
      month={calendar.month}
      activityMap={calendar.activityMap}
      weekStartsOn={resolveWeekStart(weekStartSetting, navigator.language)}
      showWeekNumbers={showWeekNumbers}
      onMonthChange={handleMonthChange}
      onSelectDay={handleSelectDay}
      onSelectWeek={handleSelectWeek}
    />
  );
}
