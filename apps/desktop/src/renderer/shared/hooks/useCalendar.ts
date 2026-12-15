import { useState, useCallback, useEffect, useRef } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import { useSetting } from "../../features/settings";
import type { DayActivity } from "../../features/calendar";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { openPeriodicNoteAt } from "./usePeriodicNotes";
/**
 * Calendar orchestration (cross-feature seam — lives in shared/, ADR-011):
 * merges settings (dailies folder/format/template), the template engine,
 * and the workspace `openNote` jump so the presentational CalendarView stays
 * feature-pure.
 *
 * Mirrors `dailies:open-today` (useShellCommands) but for an arbitrary date.
 *
 * Freshness (ADR-0140 §57): typed vault batches relevant to the daily-notes
 * folder (or truncated/revalidated/indexing signals, whose paths are
 * unknown) re-run the activity pull, debounced, while the hosting leaf is
 * visible; while hidden they only mark the map stale and the reveal pulls
 * once. Events default to the app runtime hub so plain `useCalendar` mounts
 * stay fresh; the shell passes its `app` + leaf visibility explicitly.
 */

/** Change-batch slice the calendar freshness path reads. */
export interface CalendarChangeBatch {
  generation?: number;
  truncated: boolean;
  needsTreeRefresh?: boolean;
  needsLinkRefresh?: boolean;
  paths?: Iterable<string>;
  changes?: ReadonlyArray<{ path: string }>;
}

/** Structural slice of `app.events` the calendar subscribes to. */
export interface CalendarEventsLike {
  on(
    topic: "vault:changed",
    listener: (batch: CalendarChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:external-changed",
    listener: (batch: CalendarChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:structure-changed",
    listener: (batch: CalendarChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:links-changed",
    listener: (batch: CalendarChangeBatch) => void,
  ): () => void;
  on(
    topic: "vault:revalidated",
    listener: (payload: unknown) => void,
  ): () => void;
  on(
    topic: "vault:indexing-complete",
    listener: (payload: unknown) => void,
  ): () => void;
  on(topic: "vault:reset", listener: (payload: unknown) => void): () => void;
}

export interface UseCalendarOptions {
  /** Events slice to subscribe to; defaults to the app runtime hub. */
  events?: CalendarEventsLike | null;
  /** Hosting-leaf visibility; hidden views fetch nothing. Default true. */
  visible?: boolean;
}

const CALENDAR_REFRESH_DEBOUNCE_MS = 150;

export function useCalendar(
  openNote: (path: string, line?: number) => void,
  options?: UseCalendarOptions,
) {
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
  const [refreshNonce, setRefreshNonce] = useState(0);

  const visible = options?.visible ?? true;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const staleRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolvedEvents: CalendarEventsLike | null =
    options?.events ?? getAppRuntime()?.app.events ?? null;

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
  }, [folder, dateFormat, year, month, refreshNonce]);

  // Reveal pull: exactly one refetch after invalidations landed hidden.
  useEffect(() => {
    if (visible && staleRef.current) {
      staleRef.current = false;
      setRefreshNonce((n) => n + 1);
    }
  }, [visible]);

  useEffect(() => {
    if (!resolvedEvents) return;
    const relevant = (batch: CalendarChangeBatch): boolean => {
      if (batch.truncated) return true;
      const base = folderRef.current.replace(/\/+$/, "");
      const paths =
        batch.paths ?? batch.changes?.map((change) => change.path) ?? [];
      for (const path of paths) {
        if (!base || path === base || path.startsWith(`${base}/`)) {
          return true;
        }
      }
      return false;
    };
    const scheduleRefresh = () => {
      // Hidden: ref-only staleness, zero fetches and zero setState.
      if (!visibleRef.current) {
        staleRef.current = true;
        return;
      }
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (visibleRef.current) setRefreshNonce((n) => n + 1);
        else staleRef.current = true;
      }, CALENDAR_REFRESH_DEBOUNCE_MS);
    };
    const onBatch = (batch: CalendarChangeBatch) => {
      if (relevant(batch)) scheduleRefresh();
    };
    const onBlind = () => scheduleRefresh();
    const onReset = () => {
      setActivityMap({});
      scheduleRefresh();
    };
    const offs = [
      resolvedEvents.on("vault:changed", onBatch),
      resolvedEvents.on("vault:external-changed", onBatch),
      resolvedEvents.on("vault:structure-changed", onBatch),
      resolvedEvents.on("vault:links-changed", onBatch),
      resolvedEvents.on("vault:revalidated", onBlind),
      resolvedEvents.on("vault:indexing-complete", onBlind),
      resolvedEvents.on("vault:reset", onReset),
    ];
    return () => {
      for (const off of offs) off();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [resolvedEvents]);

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
