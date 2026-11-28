/** Activity data for a single day, returned by the Rust calendar_activity command. */
export interface DayActivity {
  /** Whether a daily note exists for this date. */
  exists: boolean;
  /** Word count of the note (0 if no note). */
  word_count: number;
  /** Number of unfinished tasks (`- [ ]` lines) in the note. */
  unfinished_tasks: number;
}

/** A day cell in the calendar grid (dock view). */
export interface CalendarDay {
  /** The date this cell represents. */
  date: Date;
  /** Whether this day is in the currently displayed month. */
  isCurrentMonth: boolean;
  /** Whether this day is today. */
  isToday: boolean;
  /** Activity data, if available (undefined for days outside the fetched range). */
  activity?: DayActivity;
}

/**
 * Frontend mirror of the `basalt-calendar` serde model.
 *
 * Field names match the Rust structs byte-for-byte (snake_case, `allDay`)
 * because the model crosses IPC verbatim via `queries.save_calendar({
 * { model })`. `raw_lines` never leaves Rust (`#[serde(skip)]`), so the
 * frontend never sees it — unknown ICS lines survive the round-trip
 * invisibly.
 */

export interface CalendarEvent {
  uid: string;
  title: string;
  /** ISO without offset (`2026-09-26T10:00:00`) or date (`2026-09-26`). */
  start: string;
  end?: string;
  allDay: boolean;
  description?: string;
  /** ICS `STATUS`; `COMPLETED` is the "done" state the leaf toggles. */
  status?: string;
  /** `X-BASALT-COLOR` token painted on the event chip. */
  color?: string;
}

export interface CalendarModel {
  /** Verbatim frontmatter block incl. closing `---` (or null). */
  frontmatter: string | null;
  events: CalendarEvent[];
  /** Verbatim VCALENDAR shell lines outside any VEVENT. */
  shell_lines: string[];
  /** Verbatim text between frontmatter and the opening ```ics fence. */
  prefix: string;
  /** Verbatim text after the closing fence. */
  suffix: string;
}
