import { Icon } from "@workspace/ui/components/icons";
import { useMemo } from "react";
import { pickFocus, type PreviewAlign } from "@workspace/views";
import { PreviewFrame, useParsedPreview } from "@workspace/views/react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { CalendarEvent } from "../types";
import { isDone } from "../lib/engine";
import { cleanCalendarHit, eventFocusFields } from "../lib/event-match";
import { dayKey, monthGridForIso } from "../lib/month-grid";
import { parseCalendarPreview } from "../lib/parse-preview";
import { MonthGrid } from "./MonthGrid";

export interface CalendarPreviewProps {
  path?: string;
  variant?: "full" | "compact";
  align?: PreviewAlign;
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
  path,
  variant = "full",
  align,
  query = "",
  matchText,
  rawContent,
}: CalendarPreviewProps) {
  const { value: model, error } = useParsedPreview(
    rawContent,
    parseCalendarPreview,
    "Failed to read calendar events.",
    path ? { path, viewType: "calendar", variant } : undefined,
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
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-[var(--sat-text-faint)]">
          <Icon name="calendar-off" className="size-6 opacity-40" />
          <span className="sat-type-micro">Empty calendar</span>
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="calendar-off" className="size-8 opacity-40" />
        <span className="sat-type-compact">{error ?? "Empty calendar note."}</span>
      </div>
    );
  }

  if (!model) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full items-center justify-center p-3 text-[var(--sat-text-muted)]">
          <Icon name="calendar-month" className="size-6 animate-pulse opacity-40" />
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="calendar-month" className="size-8 animate-pulse opacity-50" />
        <span className="sat-type-compact">Loading calendar preview…</span>
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <PreviewFrame fit="fill" variant="compact" align={align}>
        <div className="mb-1 flex shrink-0 items-center justify-between sat-type-micro text-[var(--sat-text-secondary)]">
          <span className="truncate font-medium">{grid.label}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <MonthGrid grid={grid} counts={dayCounts} focusedDay={null} />
        </div>
      </PreviewFrame>
    );
  }

  return (
    <PreviewFrame fit="fill" variant="full" align={align} padding="none">
      <div className="flex-1 overflow-y-auto p-3 min-h-0">
        <div className="mb-1 flex items-center justify-between sat-type-label text-[var(--sat-text-secondary)]">
          <span className="font-medium">{grid.label}</span>
          {focusDay && (
            <span className="tabular-nums opacity-70">{focusDay}</span>
          )}
        </div>

        <MonthGrid grid={grid} counts={dayCounts} focusedDay={focusDay} />

        <div className="mt-2 flex flex-col gap-1">
          {dayEvents.length === 0 ? (
            <span className="sat-type-label italic text-[var(--sat-text-muted)]">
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
                    "min-w-0 truncate sat-type-label text-[var(--sat-text-primary)]",
                    isDone(event) &&
                      "text-[var(--sat-text-secondary)] line-through",
                  )}
                >
                  <HighlightedText text={event.title} query={query} />
                </span>
                <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
                  {event.allDay ? "all day" : timeOf(event.start)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </PreviewFrame>
  );
}

function timeOf(iso: string): string {
  return iso.length > 10 ? iso.slice(11, 16) : "—";
}
