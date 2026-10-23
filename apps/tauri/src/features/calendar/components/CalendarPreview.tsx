import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import { IconCalendarMonth, IconCalendarOff } from "@tabler/icons-react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { CalendarEvent, CalendarModel } from "../types";
import { isDone } from "../lib/events";
import {
  WEEKDAY_LABELS,
  dayKey,
  monthGridForIso,
  type GridDay,
} from "../lib/month-grid";

export interface CalendarPreviewProps {
  query?: string;
  matchText?: string;
  /** Raw calendar note text, loaded once by the shell (search store). */
  rawContent?: string | null;
}

/** Events per day, keyed by `YYYY-MM-DD`. */
function groupByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const key = dayKey(event.start);
    const bucket = days.get(key);
    if (bucket) bucket.push(event);
    else days.set(key, [event]);
  }
  for (const bucket of days.values()) {
    bucket.sort((a, b) => a.start.localeCompare(b.start));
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
  const [model, setModel] = useState<CalendarModel | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (rawContent === undefined) return;
    if (rawContent === null || rawContent.trim() === "") {
      setError("Empty calendar note.");
      return;
    }
    let cancelled = false;
    invoke<CalendarModel>("parse_calendar_content", { content: rawContent })
      .then((parsed) => {
        if (cancelled) return;
        setModel(parsed);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError("Failed to read calendar events.");
      });
    return () => {
      cancelled = true;
    };
  }, [rawContent]);

  const events = useMemo(
    () =>
      [...(model?.events ?? [])].sort((a, b) => a.start.localeCompare(b.start)),
    [model],
  );
  const byDay = useMemo(() => groupByDay(events), [events]);

  const focusEvent = useMemo(() => {
    const target = (matchText || "").trim().toLowerCase();
    const q = query.trim().toLowerCase();
    const hit = (event: CalendarEvent) => {
      const title = event.title.toLowerCase();
      const description = (event.description ?? "").toLowerCase();
      return (
        (target.length > 0 &&
          (title.includes(target) || description.includes(target))) ||
        (q.length > 0 && (title.includes(q) || description.includes(q)))
      );
    };
    if (!target && !q) return events[0] ?? null;
    return events.find(hit) ?? events[0] ?? null;
  }, [events, matchText, query]);

  const grid = useMemo(
    () => (focusEvent ? monthGridForIso(focusEvent.start) : monthGridForIso("")),
    [focusEvent],
  );
  const focusDay = focusEvent ? dayKey(focusEvent.start) : null;
  const dayEvents = focusDay ? (byDay.get(focusDay) ?? []) : events.slice(0, 4);

  if (error) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconCalendarOff className="size-8 opacity-40" />
        <span className="text-xs">{error}</span>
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

        <div className="grid grid-cols-7 gap-px text-[9px] text-[var(--sat-text-muted)]">
          {WEEKDAY_LABELS.map((label) => (
            <span key={label} className="px-1 py-0.5 text-center">
              {label}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-px">
          {grid.weeks.flat().map((cell) => (
            <DayCell
              key={cell.iso}
              cell={cell}
              count={byDay.get(cell.iso)?.length ?? 0}
              focused={cell.iso === focusDay}
            />
          ))}
        </div>

        <div className="mt-2 flex flex-col gap-1">
          {dayEvents.length === 0 ? (
            <span className="text-[11px] italic text-[var(--sat-text-muted)]">
              No events on this day.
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

interface DayCellProps {
  cell: GridDay;
  count: number;
  focused: boolean;
}

function DayCell({ cell, count, focused }: DayCellProps) {
  return (
    <div
      className={cn(
        "flex h-7 flex-col items-center justify-center rounded-sm text-[10px] tabular-nums",
        cell.inMonth
          ? "text-[var(--sat-text-secondary)]"
          : "text-[var(--sat-text-muted)]/40",
        count > 0 && cell.inMonth && "bg-[var(--sat-surface-2)]",
        focused &&
          "ring-1 ring-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)]/10 text-[var(--sat-text-primary)]",
      )}
    >
      <span>{cell.day}</span>
      <span className="flex h-1 items-center gap-px">
        {Array.from({ length: Math.min(count, 3) }).map((_, index) => (
          <span
            // Dots are a density read-out, not entities: index keys are stable here.
            key={index}
            className="size-1 rounded-full bg-[var(--sat-accent-primary)]"
          />
        ))}
      </span>
    </div>
  );
}
