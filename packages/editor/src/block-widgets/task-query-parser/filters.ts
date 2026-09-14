import { parseDate } from "./dates";
import type { ParserState } from "./types";

export function parseStatusFilter(rest: string, state: ParserState): boolean {
  if (/^done$/.test(rest)) {
    // `is_done()` semantics: done + cancelled + non_task (Obsidian parity).
    state.filters.push({ field: "status", op: "done", value: "" });
    return true;
  }
  if (/^not\s+done$/.test(rest)) {
    // `is_todo()` semantics: excludes done AND cancelled.
    state.filters.push({ field: "status", op: "not_done", value: "" });
    return true;
  }
  const is = rest.match(/^status(?:\s+is|\s*\.type\s+is)\s+(\w[\w\s]*)$/i);
  if (is) {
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
  const above = rest.match(/^priority\s+above\s+(\w+)$/);
  if (above) {
    state.filters.push({ field: "priority", op: "above", value: above[1] });
    return true;
  }
  const below = rest.match(/^priority\s+below\s+(\w+)$/);
  if (below) {
    state.filters.push({ field: "priority", op: "below", value: below[1] });
    return true;
  }
  const is = rest.match(/^priority\s+is\s+(\w+)$/);
  if (is) {
    state.filters.push({ field: "priority", op: "equals", value: is[1] });
    return true;
  }
  return false;
}

const DATE_FIELDS =
  /^(due|scheduled|start|created|happens|done|cancelled)\s+(.+)$/;

export function parseDateFilter(
  rest: string,
  state: ParserState,
  today: Date,
): boolean {
  // "no due date" / "no scheduled date" — field is empty.
  const none = rest.match(
    /^no\s+(due|scheduled|start|created|happens|done|cancelled)\s+date$/,
  );
  if (none) {
    state.filters.push({ field: none[1], op: "is_empty", value: "" });
    return true;
  }

  const dateField = DATE_FIELDS.exec(rest);
  if (!dateField) return false;
  const field = dateField[1];
  const expr = dateField[2].trim();

  if (/^is\s+empty$/.test(expr)) {
    state.filters.push({ field, op: "is_empty", value: "" });
    return true;
  }
  if (/^exists$/.test(expr)) {
    state.filters.push({ field, op: "exists", value: "" });
    return true;
  }

  // Optional comparison operator; a bare date means "on <date>".
  const opMatch = /^(before|on or before|on or after|after|on)\s+(.+)$/.exec(
    expr,
  );
  const dateToken = opMatch ? opMatch[2] : expr;
  const dateRange = parseDate(dateToken, today);
  if (!dateRange) {
    state.unsupported.push(`unrecognized date: ${expr}`);
    return true;
  }
  const op = opMatch ? opMatch[1].replace(/\s+/g, "_") : "on";

  // Single-day token: the operator applies directly.
  if (dateRange.start === dateRange.end) {
    if (op === "on") {
      state.filters.push({ field, op: "equals", value: dateRange.start });
      return true;
    }
    state.filters.push({ field, op, value: dateRange.start });
    return true;
  }

  // Ranged token (this week): "before ranges" bound at the start, "after
  // ranges" at the end, bare ranges are inclusive [start, end].
  if (op === "before" || op === "on_or_before") {
    state.filters.push({ field, op: "before", value: dateRange.start });
    return true;
  }
  if (op === "after" || op === "on_or_after") {
    state.filters.push({ field, op: "after", value: dateRange.end });
    return true;
  }
  state.filters.push({ field, op: "on_or_after", value: dateRange.start });
  state.filters.push({ field, op: "on_or_before", value: dateRange.end });
  return true;
}

export function parseTextFilter(rest: string, state: ParserState): boolean {
  const desc = rest.match(/^description\s+(includes|equals)\s+(.+)$/i);
  if (desc) {
    state.filters.push({
      field: "description",
      op: desc[1].toLowerCase(),
      value: unquote(desc[2].trim()),
    });
    return true;
  }
  const tag = rest.match(/^tags?\s+includes?\s+(.+)$/i);
  if (tag) {
    state.filters.push({
      field: "tags",
      op: "includes",
      value: unquote(tag[1].trim()).replace(/^#/, ""),
    });
    return true;
  }
  const path = rest.match(/^(path|folder|filename)\s+includes\s+(.+)$/i);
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
  if (/^is\s+recurring$/.test(rest)) {
    state.filters.push({ field: "recurrence", op: "exists", value: "" });
    return true;
  }
  if (/^is\s+not\s+recurring$/.test(rest)) {
    state.filters.push({ field: "recurrence", op: "is_empty", value: "" });
    return true;
  }
  const inc = rest.match(/^recurrence\s+includes\s+(.+)$/i);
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
  if (/^is\s+blocked$/.test(rest)) {
    state.filters.push({ field: "depends_on", op: "exists", value: "" });
    return true;
  }
  if (/^is\s+not\s+blocked$/.test(rest)) {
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
