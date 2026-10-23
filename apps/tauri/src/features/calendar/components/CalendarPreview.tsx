import { useMemo } from "react";
import { IconCalendarMonth, IconCalendarOff } from "@tabler/icons-react";
import { pickFocus, useParsedPreview } from "@workspace/views";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { CalendarEvent } from "../types";
import { isDone } from "../lib/events";
import { cleanCalendarHit, eventFocusFields } from "../lib/event-match";
import { dayKey, monthGridForIso } from "../lib/month-grid";
import { parseCalendarPreview } from "../lib/parse-preview";
import { MonthGrid } from "./MonthGrid";

export interface CalendarPreviewProps {
  query?: string;
  matchText?: string;
  /** Raw calendar note text, loaded once by the shell (search store). */
  rawContent?: string | null;
}

/** Events per day, keyed by `YYYY-MM-DD`, each bucket in start order. */
function groupByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const key = dayKey(event.start);
    const bucket = days.get(key);
    if (bucket) bucket.push(event);
    else days.set(key, [event]);
  }
  return days;
}

/**
 * Month preview for calendar notes in the search pane.
 *
 * Spatial like the canvas: the note *is* a set of dated events, so the pane
 * renders a month grid with per-day density and the matched day ringed, plus
 * that day's events. Read-only — no scheduler mount, no DnD, no save path; the
 * model is parsed from text the shell already read, by the leaf's own parser.
 */
export function CalendarPreview({
  query = "",
  matchText,
  rawContent,
}: CalendarPreviewProps) {
  const { value: model, error } = useParsedPreview(
    rawContent,
    parseCalendarPreview,
    "Failed to read calendar events.",
  );

  const events = useMemo(
    () =>
      [...(model?.events ?? [])].sort((a, b) => a.start.localeCompare(b.start)),
    [model],
  );
  const byDay = useMemo(() => groupByDay(events), [events]);
  const dayCounts = useMemo(
    () => new Map([...byDay].map(([day, list]) => [day, list.length])),
    [byDay],
  );

  // The index stores the raw note, so a hit arrives as an ICS line; strip it
  // before matching (see lib/event-match).
  const focusEvent = useMemo(() => {
    if (events.length === 0) return null;
    const focusId = pickFocus(
      events.map((event) => ({ id: event.uid, fields: eventFocusFields(event) })),
      { matchText: cleanCalendarHit(matchText), query },
    );
    return events.find((event) => event.uid === focusId) ?? null;
  }, [events, matchText, query]);

  const grid = useMemo(
    () => monthGridForIso(focusEvent?.start ?? null),
    [focusEvent],
  );
  const focusDay = focusEvent ? dayKey(focusEvent.start) : null;
  const dayEvents = focusDay ? (byDay.get(focusDay) ?? []) : [];

  const empty = rawContent != null && rawContent.trim() === "";
  if (error || empty) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconCalendarOff className="size-8 opacity-40" />
        <span className="text-xs">{error ?? "Empty calendar note."}</span>
      </div>
    );
  }

  if (!model) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconCalendarMonth className="size-8 animate-pulse opacity-50" />
        <span className="text-xs">Loading calendar preview…</span>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5 text-[11px] text-[var(--sat-text-muted)]">
        <div className="flex items-center gap-1.5 font-medium">
          <IconCalendarMonth
            size={13}
            className="text-[var(--sat-accent-primary)]"
          />
          <span>Calendar Note</span>
        </div>
        <span className="text-[10px] opacity-75">
          {events.length} {events.length === 1 ? "event" : "events"}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 min-h-0">
        <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--sat-text-secondary)]">
          <span className="font-medium">{grid.label}</span>
          {focusDay && (
            <span className="tabular-nums opacity-70">{focusDay}</span>
          )}
        </div>

        <MonthGrid grid={grid} counts={dayCounts} focusedDay={focusDay} />

        <div className="mt-2 flex flex-col gap-1">
          {dayEvents.length === 0 ? (
            <span className="text-[11px] italic text-[var(--sat-text-muted)]">
              {focusDay ? "No events on this day." : "No dated events."}
            </span>
          ) : (
            dayEvents.map((event) => (
              <div
                key={event.uid}
                className="flex items-baseline justify-between gap-2 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 py-1"
              >
                <span
                  className={cn(
                    "min-w-0 truncate text-[11px] text-[var(--sat-text-primary)]",
                    isDone(event) &&
                      "text-[var(--sat-text-secondary)] line-through",
                  )}
                >
                  <HighlightedText text={event.title} query={query} />
                </span>
                <span className="shrink-0 text-[10px] tabular-nums text-[var(--sat-text-muted)]">
                  {event.allDay ? "all day" : timeOf(event.start)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function timeOf(iso: string): string {
  return iso.length > 10 ? iso.slice(11, 16) : "—";
}
