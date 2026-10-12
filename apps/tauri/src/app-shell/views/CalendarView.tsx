import {
  CalendarView as CalendarGrid,
  resolveWeekStart,
} from "../../features/calendar";
import { useWorkspaceActions, useCalendar, openPeriodicNoteAt } from "../../shared";
import { useSetting } from "../../features/settings";

/**
 * Calendar view — the right dock's registered view.
 * Shell glue only (ADR-011 view registry pattern): pulls the workspace
 * `openNote` seam + the shared useCalendar orchestration hook, then hands
 * a fully presentational CalendarView.
 */
export function CalendarView() {
  const { openNote } = useWorkspaceActions();
  const calendar = useCalendar(openNote);

  const weekStartSetting = useSetting("calendarWeekStart");
  const showWeekNumbers = useSetting("calendarShowWeekNumbers");

  return (
    <CalendarGrid
      year={calendar.year}
      month={calendar.month}
      activityMap={calendar.activityMap}
      weekStartsOn={resolveWeekStart(weekStartSetting, navigator.language)}
      showWeekNumbers={showWeekNumbers}
      onMonthChange={(y, m) => {
        calendar.setYear(y);
        calendar.setMonth(m);
      }}
      onSelectDay={(date) => void calendar.openDate(date)}
      onSelectWeek={(weekStart) =>
        void openPeriodicNoteAt("weekly", weekStart, openNote)
      }
    />
  );
}
