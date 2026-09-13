import { CalendarDock, resolveWeekStart } from "../../features/calendar";
import { useWorkspaceActions } from "../../shared";
import { useCalendar } from "../../shared/useCalendar";
import { useSetting } from "../../features/settings/lib/settings-data";

/**
 * Calendar view — the right dock's registered view.
 * Shell glue only (ADR-018 view registry pattern): pulls the workspace
 * `openNote` seam + the shared useCalendar orchestration hook, then hands
 * a fully presentational CalendarDock.
 */
export function Calendar() {
  const { openNote } = useWorkspaceActions();
  const calendar = useCalendar(openNote);

  const weekStartSetting = useSetting("calendarWeekStart");
  const showWeekNumbers = useSetting("calendarShowWeekNumbers");

  return (
    <CalendarDock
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
    />
  );
}
