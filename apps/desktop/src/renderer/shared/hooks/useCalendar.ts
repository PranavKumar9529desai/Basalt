import { useState, useCallback, useEffect } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import { useSetting } from "../../features/settings";
import type { DayActivity } from "../../features/calendar";
import { openPeriodicNoteAt } from "./usePeriodicNotes";
/**
 * Calendar orchestration (cross-feature seam — lives in shared/, ADR-011):
 * merges settings (dailies folder/format/template), the template engine,
 * and the workspace `openNote` jump so the presentational CalendarView stays
 * feature-pure.
 *
 * Mirrors `dailies:open-today` (useShellCommands) but for an arbitrary date.
 */
export function useCalendar(openNote: (path: string, line?: number) => void) {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth() + 1); // 1-12

  // Subscribed (not imperative getSetting) so an import applied or a settings
  // edit mid-session refetches the activity map without a month flip.
  const folder = useSetting("dailyNotesFolder");
  const dateFormat = useSetting("dailyNoteDateFormat");

  // Activity data for the currently displayed month (fetched from Rust).
  const [activityMap, setActivityMap] = useState<
    Record<string, DayActivity | undefined>
  >(
    {},
  );

  useEffect(() => {
    let cancelled = false;
    queries
      .calendar_activity({
        parent: folder,
        date_format: dateFormat,
        year,
        month,
      })
      .then(expectSuccess)
      .then((data) => {
        if (!cancelled)
          setActivityMap(
            Object.fromEntries(
              Object.entries(data).filter(
                (entry) => entry[1] !== undefined,
              ) as Array<[string, NonNullable<(typeof data)[string]>]>,
            ),
          );
      })
      .catch((err) => {
        console.warn(`calendar_activity failed (${year}-${month}):`, err);
      });
    return () => {
      cancelled = true;
    };
  }, [folder, dateFormat, year, month]);

  // Open (or create) the daily note for a specific date.
  const openDate = useCallback(
    (date: Date) => void openPeriodicNoteAt("daily", date, openNote),
    [openNote],
  );

  return {
    year,
    month,
    setYear,
    setMonth,
    openDate,
    activityMap,
  };
}
