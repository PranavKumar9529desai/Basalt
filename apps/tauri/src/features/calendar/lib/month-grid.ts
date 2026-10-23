// Month grid for calendar surfaces that cannot mount the leaf's scheduler
// (search preview). Pure date math: no DOM, no IPC, no locale-dependent parsing
// of event strings — a day is the first ten characters of an ISO `start`.
//
// Weekday order is Monday-first, matching the calendar leaves.

export interface GridDay {
  /** `YYYY-MM-DD` in UTC. */
  iso: string;
  /** Day of month, 1–31. */
  day: number;
  /** False for the lead/trail days borrowed from the neighbouring months. */
  inMonth: boolean;
}

export interface MonthGrid {
  year: number;
  /** 0-based, like `Date`. */
  month: number;
  weeks: GridDay[][];
  label: string;
}

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function isoOf(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month, day));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** The `YYYY-MM-DD` an ISO timestamp or date string belongs to. */
export function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

export function buildMonthGrid(year: number, month: number): MonthGrid {
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // Date.getUTCDay(): 0 = Sunday. Shift so Monday is 0.
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const weekCount = Math.ceil((lead + daysInMonth) / 7);

  const weeks: GridDay[][] = [];
  for (let week = 0; week < weekCount; week += 1) {
    const days: GridDay[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const dayNumber = week * 7 + weekday - lead + 1;
      const date = new Date(Date.UTC(year, month, dayNumber));
      days.push({
        iso: isoOf(year, month, dayNumber),
        day: date.getUTCDate(),
        inMonth: dayNumber >= 1 && dayNumber <= daysInMonth,
      });
    }
    weeks.push(days);
  }

  const label = new Date(Date.UTC(year, month, 1)).toLocaleString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return { year, month, weeks, label };
}

/** Grid for the month an ISO timestamp/date falls in. */
export function monthGridForIso(iso: string): MonthGrid {
  const [year, month] = dayKey(iso).split("-").map(Number);
  if (!year || month === undefined) {
    const now = new Date();
    return buildMonthGrid(now.getUTCFullYear(), now.getUTCMonth());
  }
  return buildMonthGrid(year, month - 1);
}
