import { DATE_OP_RE, EMPTY_RE, EXISTS_RE } from "./grammar";

function fmt(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftDays(date: Date, days: number): Date {
  const out = new Date(date);
  out.setDate(out.getDate() + days);
  return out;
}

// Monday of the week containing `date`.
function startOfWeek(date: Date): Date {
  const out = new Date(date);
  const dow = (out.getDay() + 6) % 7;
  out.setDate(out.getDate() - dow);
  return out;
}

/** Resolve a relative date token ("today", "this week", …) to a day range. */
function resolveDateToken(
  token: string,
  today: Date,
): { start: string; end: string } | null {
  const t = token.toLowerCase().trim();
  if (t === "today") return { start: fmt(today), end: fmt(today) };
  if (t === "tomorrow") {
    const d = shiftDays(today, 1);
    return { start: fmt(d), end: fmt(d) };
  }
  if (t === "yesterday") {
    const d = shiftDays(today, -1);
    return { start: fmt(d), end: fmt(d) };
  }
  if (t === "this week") {
    const start = startOfWeek(today);
    const end = shiftDays(start, 6);
    return { start: fmt(start), end: fmt(end) };
  }
  if (t === "next week") {
    const start = shiftDays(startOfWeek(today), 7);
    const end = shiftDays(start, 6);
    return { start: fmt(start), end: fmt(end) };
  }
  if (t === "last week") {
    const start = shiftDays(startOfWeek(today), -7);
    const end = shiftDays(start, 6);
    return { start: fmt(start), end: fmt(end) };
  }
  return null;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse `YYYY-MM-DD` or a relative token; null when unrecognized. */
export function parseDate(
  value: string,
  today: Date,
): { start: string; end: string } | null {
  if (DATE_RE.test(value.trim())) {
    return { start: value.trim(), end: value.trim() };
  }
  return resolveDateToken(value, today);
}

export type DateExpression =
  | { kind: "empty" }
  | { kind: "exists" }
  | { kind: "range"; op: string; range: { start: string; end: string } };

/** Parse the date expression used by both the parser and chunk boundary finder. */
export function parseDateExpression(
  expr: string,
  today: Date,
): DateExpression | null {
  if (EMPTY_RE.test(expr)) return { kind: "empty" };
  if (EXISTS_RE.test(expr)) return { kind: "exists" };

  const opMatch = DATE_OP_RE.exec(expr);
  const dateToken = opMatch ? opMatch[2] : expr;
  const range = parseDate(dateToken, today);
  if (!range) return null;

  return {
    kind: "range",
    op: opMatch ? opMatch[1].replace(/\s+/g, "_") : "on",
    range,
  };
}
