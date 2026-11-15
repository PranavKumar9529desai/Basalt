import { basename, isMarkdownPath, normalizePath, pathWithoutExt } from "@workspace/ui";
import type { Periodicity } from "./types";

/**
 * Steps a date forward or backward by the specified periodic cadence.
 * Handles month-end clamping (e.g. Jan 31 -> Feb 28) and leap years.
 */
export function stepDate(date: Date, period: Periodicity, step: number): Date {
  const result = new Date(date);
  switch (period) {
    case "daily":
      result.setDate(result.getDate() + step);
      return result;
    case "weekly":
      result.setDate(result.getDate() + step * 7);
      return result;
    case "monthly": {
      const targetMonth = result.getMonth() + step;
      const originalDay = result.getDate();
      result.setDate(1);
      result.setMonth(targetMonth);
      const maxDays = new Date(
        result.getFullYear(),
        result.getMonth() + 1,
        0,
      ).getDate();
      result.setDate(Math.min(originalDay, maxDays));
      return result;
    }
    case "quarterly":
      return stepDate(date, "monthly", step * 3);
    case "yearly": {
      const originalDay = result.getDate();
      const originalMonth = result.getMonth();
      result.setDate(1);
      result.setFullYear(result.getFullYear() + step);
      result.setMonth(originalMonth);
      const maxDays = new Date(
        result.getFullYear(),
        originalMonth + 1,
        0,
      ).getDate();
      result.setDate(Math.min(originalDay, maxDays));
      return result;
    }
  }
}

/**
 * Calculates the start date of the week containing `anchorDate` according to
 * `weekStartDay` (0 = Sunday, 1 = Monday).
 */
export function getWeekStart(anchorDate: Date, weekStartDay = 1): Date {
  const day = anchorDate.getDay();
  const offsetFromStart = (day - weekStartDay + 7) % 7;
  return new Date(
    anchorDate.getFullYear(),
    anchorDate.getMonth(),
    anchorDate.getDate() - offsetFromStart,
  );
}

/**
 * Computes the relative date for a given day-of-week (0 = Sun .. 6 = Sat)
 * within the week of `anchorDate`.
 */
export function getRelativeDayOfWeek(
  anchorDate: Date,
  targetDay: number,
  weekStartDay = 1,
): Date {
  const weekStart = getWeekStart(anchorDate, weekStartDay);
  const targetOffsetFromStart = (targetDay - weekStartDay + 7) % 7;
  return new Date(
    weekStart.getFullYear(),
    weekStart.getMonth(),
    weekStart.getDate() + targetOffsetFromStart,
  );
}

/**
 * Converts a Moment format string into a RegExp with named capture groups.
 */
function buildFormatRegex(format: string): RegExp {
  const parts: string[] = [];
  const tokenRegex =
    /\[([^\]]*)\]|Y{4}|Y{2}|g{4}|g{2}|G{4}|G{2}|M{4}|M{3}|M{2}|M{1}|D{2}|D{1}|w{2}|w{1}|W{2}|W{1}|Q/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(format)) !== null) {
    if (match.index > lastIndex) {
      const literal = format.slice(lastIndex, match.index);
      parts.push(literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    }
    const token = match[0];
    if (token.startsWith("[")) {
      const content = match[1] ?? "";
      parts.push(content.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    } else if (token === "YYYY") {
      parts.push("(?<year>\\d{4})");
    } else if (token === "YY") {
      parts.push("(?<year2>\\d{2})");
    } else if (token === "gggg" || token === "GGGG") {
      parts.push("(?<weekYear>\\d{4})");
    } else if (token === "gg" || token === "GG") {
      parts.push("(?<weekYear2>\\d{2})");
    } else if (token === "MM") {
      parts.push("(?<month>\\d{2})");
    } else if (token === "M") {
      parts.push("(?<month>\\d{1,2})");
    } else if (token === "DD") {
      parts.push("(?<day>\\d{2})");
    } else if (token === "D") {
      parts.push("(?<day>\\d{1,2})");
    } else if (token === "ww" || token === "WW") {
      parts.push("(?<week>\\d{2})");
    } else if (token === "w" || token === "W") {
      parts.push("(?<week>\\d{1,2})");
    } else if (token === "Q") {
      parts.push("(?<quarter>[1-4])");
    }
    lastIndex = tokenRegex.lastIndex;
  }
  if (lastIndex < format.length) {
    const literal = format.slice(lastIndex);
    parts.push(literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
  return new RegExp(`^${parts.join("")}$`);
}

/**
 * Parses a Date from a periodic note filename using its configured format.
 */
export function parsePeriodicFilename(
  filename: string,
  format: string,
): Date | null {
  const normalized = normalizePath(filename);
  const clean = isMarkdownPath(normalized)
    ? pathWithoutExt(normalized)
    : normalized;
  const target = format.includes("/") ? clean : basename(clean);
  const regex = buildFormatRegex(format);
  const match = regex.exec(target);
  if (!match || !match.groups) return null;

  const { year, year2, weekYear, weekYear2, month, day, week, quarter } =
    match.groups;

  let y = year ? Number(year) : year2 ? 2000 + Number(year2) : undefined;
  const wy = weekYear
    ? Number(weekYear)
    : weekYear2
      ? 2000 + Number(weekYear2)
      : undefined;

  if (wy !== undefined && week !== undefined) {
    const weekNum = Number(week);
    const jan4 = new Date(wy, 0, 4);
    const jan4Day = (jan4.getDay() + 6) % 7;
    const monWeek1 = new Date(wy, 0, 4 - jan4Day);
    return new Date(monWeek1.getTime() + (weekNum - 1) * 7 * 86400000);
  }

  if (y === undefined && wy !== undefined) {
    y = wy;
  }
  if (y === undefined) return null;

  if (quarter !== undefined) {
    const q = Number(quarter);
    return new Date(y, (q - 1) * 3, 1);
  }

  const m = month ? Number(month) - 1 : 0;
  const d = day ? Number(day) : 1;
  return new Date(y, m, d);
}

/**
 * Finds the first note strictly after `currentDate` in a list sorted ascending.
 */
export function findNextChronologicalNote<T extends { date: Date }>(
  notes: T[],
  currentDate: Date,
): T | null {
  const currentMs = currentDate.getTime();
  for (const note of notes) {
    if (note.date.getTime() > currentMs) {
      return note;
    }
  }
  return null;
}

/**
 * Finds the last note strictly before `currentDate` in a list sorted ascending.
 */
export function findPrevChronologicalNote<T extends { date: Date }>(
  notes: T[],
  currentDate: Date,
): T | null {
  const currentMs = currentDate.getTime();
  for (let i = notes.length - 1; i >= 0; i--) {
    if (notes[i].date.getTime() < currentMs) {
      return notes[i];
    }
  }
  return null;
}
