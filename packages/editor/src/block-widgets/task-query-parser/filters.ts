import { parseDateExpression } from "./dates";
import {
  BLOCKED_RE,
  DATE_FIELDS_RE,
  DESCRIPTION_RE,
  DONE_RE,
  NOT_BLOCKED_RE,
  NOT_DONE_RE,
  NOT_RECURRING_RE,
  NO_DATE_RE,
  PATH_RE,
  PRIORITY_ABOVE_RE,
  PRIORITY_BELOW_RE,
  PRIORITY_IS_RE,
  RECURRENCE_INCLUDES_RE,
  RECURRING_RE,
  STATUS_IS_RE,
  TAG_RE,
} from "./grammar";
import type { ParserState } from "./types";

export function parseStatusFilter(rest: string, state: ParserState): boolean {
  const done = DONE_RE.exec(rest);
  if (done && done[0] === rest) {
    // `is_done()` semantics: done + cancelled + non_task (Obsidian parity).
    state.filters.push({ field: "status", op: "done", value: "" });
    return true;
  }
  const notDone = NOT_DONE_RE.exec(rest);
  if (notDone && notDone[0] === rest) {
    // `is_todo()` semantics: excludes done AND cancelled.
    state.filters.push({ field: "status", op: "not_done", value: "" });
    return true;
  }
  const is = STATUS_IS_RE.exec(rest);
  if (is && is[0] === rest) {
    state.filters.push({
      field: "status",
      op: "equals",
      value: is[1].trim().toLowerCase(),
    });
    return true;
  }
  return false;
}

export function parsePriorityFilter(rest: string, state: ParserState): boolean {
  const above = PRIORITY_ABOVE_RE.exec(rest);
  if (above && above[0] === rest) {
    state.filters.push({ field: "priority", op: "above", value: above[1] });
    return true;
  }
  const below = PRIORITY_BELOW_RE.exec(rest);
  if (below && below[0] === rest) {
    state.filters.push({ field: "priority", op: "below", value: below[1] });
    return true;
  }
  const is = PRIORITY_IS_RE.exec(rest);
  if (is && is[0] === rest) {
    state.filters.push({ field: "priority", op: "equals", value: is[1] });
    return true;
  }
  return false;
}

export function parseDateFilter(
  rest: string,
  state: ParserState,
  today: Date,
): boolean {
  // "no due date" / "no scheduled date" — field is empty.
  const none = NO_DATE_RE.exec(rest);
  if (none && none[0] === rest) {
    state.filters.push({ field: none[1], op: "is_empty", value: "" });
    return true;
  }

  const dateField = DATE_FIELDS_RE.exec(rest);
  if (!dateField) return false;
  const field = dateField[1];
  const expr = dateField[2].trim();
  const parsed = parseDateExpression(expr, today);
  if (!parsed) {
    state.unsupported.push(`unrecognized date: ${expr}`);
    return true;
  }
  if (parsed.kind === "empty") {
    state.filters.push({ field, op: "is_empty", value: "" });
    return true;
  }
  if (parsed.kind === "exists") {
    state.filters.push({ field, op: "exists", value: "" });
    return true;
  }

  const { op, range } = parsed;

  // Single-day token: the operator applies directly.
  if (range.start === range.end) {
    if (op === "on") {
      state.filters.push({ field, op: "equals", value: range.start });
      return true;
    }
    state.filters.push({ field, op, value: range.start });
    return true;
  }

  // Ranged token (this week): "before ranges" bound at the start, "after
  // ranges" at the end, bare ranges are inclusive [start, end].
  if (op === "before" || op === "on_or_before") {
    state.filters.push({ field, op: "before", value: range.start });
    return true;
  }
  if (op === "after" || op === "on_or_after") {
    state.filters.push({ field, op: "after", value: range.end });
    return true;
  }
  state.filters.push({ field, op: "on_or_after", value: range.start });
  state.filters.push({ field, op: "on_or_before", value: range.end });
  return true;
}

export function parseTextFilter(rest: string, state: ParserState): boolean {
  const desc = DESCRIPTION_RE.exec(rest);
  if (desc) {
    state.filters.push({
      field: "description",
      op: desc[1].toLowerCase(),
      value: unquote(desc[2].trim()),
    });
    return true;
  }
  const tag = TAG_RE.exec(rest);
  if (tag) {
    // A tag name cannot contain whitespace, so a greedy `tags include #a #b`
    // is several filters, not one operand. ANDing them is the intent.
    for (const value of unquote(tag[1].trim()).split(/\s+/).filter(Boolean)) {
      state.filters.push({
        field: "tags",
        op: "includes",
        value: value.replace(/^#/, ""),
      });
    }
    return true;
  }
  const path = PATH_RE.exec(rest);
  if (path) {
    state.filters.push({
      field: path[1].toLowerCase(),
      op: "includes",
      value: unquote(path[2].trim()),
    });
    return true;
  }
  return false;
}

export function parseRecurrenceFilter(
  rest: string,
  state: ParserState,
): boolean {
  if (RECURRING_RE.test(rest) && rest === "is recurring") {
    state.filters.push({ field: "recurrence", op: "exists", value: "" });
    return true;
  }
  if (NOT_RECURRING_RE.test(rest) && rest === "is not recurring") {
    state.filters.push({ field: "recurrence", op: "is_empty", value: "" });
    return true;
  }
  const inc = RECURRENCE_INCLUDES_RE.exec(rest);
  if (inc) {
    state.filters.push({
      field: "recurrence",
      op: "includes",
      value: unquote(inc[1].trim()),
    });
    return true;
  }
  return false;
}

export function parseDependencyFilter(
  rest: string,
  state: ParserState,
): boolean {
  if (BLOCKED_RE.test(rest) && rest === "is blocked") {
    state.filters.push({ field: "depends_on", op: "exists", value: "" });
    return true;
  }
  if (NOT_BLOCKED_RE.test(rest) && rest === "is not blocked") {
    state.filters.push({ field: "depends_on", op: "is_empty", value: "" });
    return true;
  }
  return false;
}

function unquote(s: string): string {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1);
  }
  return s;
}
