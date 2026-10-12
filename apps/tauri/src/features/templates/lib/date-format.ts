/**
 * Moment.js-compatible subset formatter (ADR-029, §Conventions 2 & 3).
 *
 * Handles the tokens Basalt templates support, in the local timezone:
 * `YYYY YY MMMM MMM MM M DD D dddd ddd dd d HH H hh h mm m ss s A a`.
 * Unknown text passes through untouched; a literal token is escaped with
 * square brackets, Moment-style (`YYYY[Q]`).
 */

const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const DAYS_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Returns the ISO 8601 week-numbering year and week number. */
export function getIsoWeekInfo(date: Date): { year: number; week: number } {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayNr = (target.getDay() + 6) % 7 + 1;
  target.setDate(target.getDate() - dayNr + 4);
  const isoYear = target.getFullYear();
  const firstThursday = new Date(isoYear, 0, 4);
  const firstDayNr = (firstThursday.getDay() + 6) % 7 + 1;
  firstThursday.setDate(firstThursday.getDate() - firstDayNr + 4);
  const weekNumber =
    1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return { year: isoYear, week: weekNumber };
}

/** Tokens matched longest-first so `YYYY` beats `YY` and `MMMM` beats `MM`. */
const TOKEN_RE =
  /\[[^\]]*\]|Y{4}|Y{2}|g{4}|g{2}|G{4}|G{2}|M{4}|M{3}|M{2}|M{1}|D{2}|D{1}|d{4}|d{3}|d{2}|d{1}|w{2}|w{1}|W{2}|W{1}|Q|H{2}|H{1}|h{2}|h{1}|m{2}|m{1}|s{2}|s{1}|A|a/g;
export function formatDate(date: Date, format: string): string {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const weekDay = date.getDay();
  const hours = date.getHours();
  const hours12 = hours % 12 || 12;
  const quarter = Math.floor(month / 3) + 1;
  const weekInfo = getIsoWeekInfo(date);

  const tokens: Record<string, string> = {
    gggg: String(weekInfo.year),
    gg: pad(weekInfo.year % 100),
    GGGG: String(weekInfo.year),
    GG: pad(weekInfo.year % 100),
    ww: pad(weekInfo.week),
    w: String(weekInfo.week),
    WW: pad(weekInfo.week),
    W: String(weekInfo.week),
    Q: String(quarter),
    YYYY: String(year),
    YY: pad(year % 100),
    MMMM: MONTHS_FULL[month],
    MMM: MONTHS_SHORT[month],
    MM: pad(month + 1),
    M: String(month + 1),
    DD: pad(day),
    D: String(day),
    dddd: DAYS_FULL[weekDay],
    ddd: DAYS_SHORT[weekDay],
    dd: pad(weekDay),
    d: String(weekDay),
    HH: pad(hours),
    H: String(hours),
    hh: pad(hours12),
    h: String(hours12),
    mm: pad(date.getMinutes()),
    m: String(date.getMinutes()),
    ss: pad(date.getSeconds()),
    s: String(date.getSeconds()),
    A: hours < 12 ? "AM" : "PM",
    a: hours < 12 ? "am" : "pm",
  };

  return format.replace(TOKEN_RE, (token) => {
    if (token.startsWith("[")) return token.slice(1, -1);
    return tokens[token] ?? token;
  });
}

/** Rendering defaults for the bare `{{date}}` / `{{time}}` variables. */
export const DEFAULT_DATE_FORMAT = "YYYY-MM-DD";
export const DEFAULT_WEEKLY_FORMAT = "gggg-[W]ww";
export const DEFAULT_MONTHLY_FORMAT = "YYYY-MM";
export const DEFAULT_QUARTERLY_FORMAT = "YYYY-[Q]Q";
export const DEFAULT_YEARLY_FORMAT = "YYYY";
export const DEFAULT_TIME_FORMAT = "HH:mm";
