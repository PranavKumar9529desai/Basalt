// Calendar notes have no structured search body: the index stores the raw note
// (frontmatter + ICS fence), so a hit's matched line is an ICS line such as
// `SUMMARY:Standup` or `DTSTART;VALUE=DATE:20261021`. This turns that line into
// the text an event is matched on, and lists the fields each event owns.

import type { CalendarEvent } from "../types";
import { dayKey } from "./month-grid";

const ICS_LINE =
  /^(SUMMARY|DESCRIPTION|LOCATION|STATUS|UID|DTSTART|DTEND)([^:]*):(.*)$/i;

/**
 * Reduce an indexed calendar line to comparable text: strips the ICS property
 * name (and any parameters), unescapes `\,`/`\n`, and rewrites a compact
 * `YYYYMMDD` date to `YYYY-MM-DD`. Non-ICS lines pass through trimmed.
 */
export function cleanCalendarHit(line: string | null | undefined): string {
  const raw = (line ?? "").trim();
  if (!raw) return "";
  const match = ICS_LINE.exec(raw);
  const value = match ? match[3]! : raw;
  const unescaped = value.replace(/\\,/g, ",").replace(/\\n/gi, " ").trim();
  const compactDate = /^(\d{4})(\d{2})(\d{2})/.exec(unescaped);
  if (compactDate) {
    return `${compactDate[1]}-${compactDate[2]}-${compactDate[3]}`;
  }
  return unescaped;
}

/** Every text form the index may report for one event, without duplicates. */
export function eventFocusFields(event: CalendarEvent): string[] {
  return [
    ...new Set(
      [event.title, event.description ?? "", dayKey(event.start), event.start].filter(
        (field) => field.length > 0,
      ),
    ),
  ];
}
