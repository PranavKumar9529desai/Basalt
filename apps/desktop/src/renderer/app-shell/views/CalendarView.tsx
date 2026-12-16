import { useCallback } from "react";
import {
  CalendarView as CalendarGrid,
  resolveWeekStart,
} from "../../features/calendar";
import { useCalendar, openPeriodicNoteAt } from "../../shared";
import type { CalendarEventsLike } from "../../shared/hooks/useCalendar";
import type { PanelLeafLike } from "../../shared/hooks/useBacklinkPanel";
import { useLeafVisible } from "../../shared/hooks/useLeafVisible";
import { openNote } from "../../shared/actions/workspaceActions";
import { useSetting } from "../../features/settings";

/**
 * Calendar view — the right dock's registered view.
 * Shell glue only (ADR-011 view registry pattern): pulls the workspace
 * `openNote` seam + the shared useCalendar orchestration hook, then hands
 * a fully presentational CalendarView. Freshness wiring only: the hub
 * `app` slice and this leaf's visibility feed the hook's typed-batch
 * subscription, so activity dots refresh while visible (ADR-0140 §57).
 */
export function CalendarView({
  leaf,
  app,
}: {
  leaf?: PanelLeafLike | null;
  app?: { events: CalendarEventsLike } | null;
} = {}) {
  const visible = useLeafVisible(leaf ?? null);
  const calendar = useCalendar(openNote, {
    events: app?.events,
    visible,
  });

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
