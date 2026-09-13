import type {
  ParsedTaskQuery,
  TaskDisplayOptions,
  TaskFilter,
  TaskSort,
} from "./task-query-types";
import { DEFAULT_TASK_DISPLAY } from "./task-query-types";

// Parses each line of a ```tasks block into engine filters/sorts/groups/limit
// plus frontend display options (ADR-048 §4.2). Filters are AND-combined.
// Multiple instructions may share a single line ("not done limit 20") — a
// friendly superset of Obsidian Tasks' one-instruction-per-line grammar;
// value-consuming filters stay greedy ("tags include #work #urgent" is one).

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

interface ParserState {
  filters: TaskFilter[];
  sorts: TaskSort[];
  groups: string[];
  limit: number | null;
  display: TaskDisplayOptions;
  unsupported: string[];
}

/**
 * Parse a ```tasks block body into an engine query + display options.
 * One-line and per-line instructions mix freely ([`splitInstructionChunks`]);
 * unrecognized instructions are collected (not fatal) and surfaced via
 * `unsupported` so the widget can show an explain footer.
 */
export function parseTaskQuery(
  body: string,
  now: Date = new Date(),
): ParsedTaskQuery {
  const state: ParserState = {
    filters: [],
    sorts: [],
    groups: [],
    limit: null,
    display: { ...DEFAULT_TASK_DISPLAY },
    unsupported: [],
  };

  for (const line of splitInstructions(body)) {
    const chunks = splitInstructionChunks(line, now);
    if (!chunks) {
      state.unsupported.push(line);
      continue;
    }
    for (const chunk of chunks) {
      const handled =
        parseStatusFilter(chunk, state) ||
        parsePriorityFilter(chunk, state) ||
        parseDateFilter(chunk, state, now) ||
        parseTextFilter(chunk, state) ||
        parseRecurrenceFilter(chunk, state) ||
        parseDependencyFilter(chunk, state) ||
        parseSortLine(chunk, state) ||
        parseGroupLine(chunk, state) ||
        parseLimitLine(chunk, state) ||
        parseDisplayLine(chunk, state);
      if (!handled) {
        state.unsupported.push(chunk);
      }
    }
  }

  return {
    query: {
      filters: state.filters,
      sorts: state.sorts,
      groups: state.groups,
      limit: state.limit,
    },
    display: state.display,
    unsupported: state.unsupported,
  };
}

/** Split raw block body into non-empty instruction lines (skips `#` comments). */
export function splitInstructions(body: string): string[] {
  return body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
}

/**
 * Split a raw line into instruction chunks; `null` when the line cannot be
 * tokenized at all (→ unsupported as a whole). This is the one-line extension
 * over ADR-048 §4.2/`splitInstructions`: "not done limit 20" tokenizes to
 * ["not done", "limit 20"]. Value-consuming filters stay greedy — "tags
 * include #work #urgent" is ONE chunk, while "tags include #work limit 10"
 * splits because its remainder tokenizes as further instructions.
 */
export function splitInstructionChunks(
  line: string,
  now: Date = new Date(),
): string[] | null {
  const chunks: string[] = [];
  let rest = line.trim();
  while (rest.length > 0) {
    const next = matchInstructionChunk(rest, now);
    if (!next) return null;
    chunks.push(next.chunk);
    rest = next.rest.trim();
  }
  return chunks;
}

/** Fixed-form instructions (no unbounded values). Case semantics mirror the
 *  whole-line parsers, so chunking never changes what a line parses as. */
const FIXED_INSTRUCTION_RE =
  /^(?:not\s+done|done|priority\s+(?:above|below|is)\s+\w+|no\s+(?:due|scheduled|start|created|happens|done|cancelled)\s+date|is\s+not\s+recurring|is\s+recurring|is\s+not\s+blocked|is\s+blocked|sort\s+by\s+[\w.]+(?:\s+reverse)?|group\s+by\s+[\w.]+|limit\s+\d+)(?=\s|$)/;

/** Display instructions — case-insensitive, matching `parseDisplayLine`. */
const DISPLAY_INSTRUCTION_RE =
  /^(?:hide\s+(?:priority|due\s+date|scheduled\s+date|start\s+date|created\s+date|recurrence\s+rule|tags|task\s+count|toolbar)|show\s+urgency|full\s+mode|short\s+mode|view\s+(?:list|table))(?=\s|$)/i;

/** Prefixes of value-consuming filters (greedy values; a trailing instruction
 *  is split off only when the remainder tokenizes as instructions). */
const VALUE_INSTRUCTION_PREFIX_RE =
  /^(?:description\s+(?:includes|equals)|tags?\s+includes?|(?:path|folder|filename)\s+includes|recurrence\s+includes|status(?:\s+is|\s*\.type\s+is))\s+/i;

/** Match one instruction at the start of `rest`. Date fields are tried first
 *  so `done before 2026-01-01` is a date filter, not status + garbage. */
function matchInstructionChunk(
  rest: string,
  now: Date,
): { chunk: string; rest: string } | null {
  const date = matchDateChunk(rest, now);
  if (date) return date;

  const fixed = FIXED_INSTRUCTION_RE.exec(rest);
  if (fixed) {
    return {
      chunk: rest.slice(0, fixed[0].length),
      rest: rest.slice(fixed[0].length),
    };
  }
  const display = DISPLAY_INSTRUCTION_RE.exec(rest);
  if (display) {
    return {
      chunk: rest.slice(0, display[0].length),
      rest: rest.slice(display[0].length),
    };
  }
  return matchValueChunk(rest, now);
}

/** Date-field instruction: field + the longest token prefix that parses as a
 *  date expression ("due this week limit 10" → "due this week" + "limit 10").
 *  When no prefix parses but the expression itself tokenizes as instructions
 *  ("done limit 10"), bail so the bare status matcher owns the line; otherwise
 *  consume everything and let the chain report "unrecognized date: <expr>". */
function matchDateChunk(
  rest: string,
  now: Date,
): { chunk: string; rest: string } | null {
  const m = /^(?:due|scheduled|start|created|happens|done|cancelled)\s+/.exec(
    rest,
  );
  if (!m) return null;
  const expr = rest.slice(m[0].length);
  const tokens: Array<{ start: number; end: number }> = [];
  for (const tm of expr.matchAll(/\S+/g)) {
    tokens.push({ start: tm.index, end: tm.index + tm[0].length });
  }
  for (let k = tokens.length; k >= 1; k--) {
    if (!isValidDateExpr(expr.slice(0, tokens[k - 1].end), now)) continue;
    const cut = m[0].length + tokens[k - 1].end;
    return { chunk: rest.slice(0, cut), rest: rest.slice(cut) };
  }
  if (tokens.length === 0 || splitInstructionChunks(expr, now) !== null) {
    return null;
  }
  return { chunk: rest, rest: "" };
}

/** Mirror of the date-expression acceptance logic inside `parseDateFilter`,
 *  used purely to find instruction boundaries. */
function isValidDateExpr(expr: string, now: Date): boolean {
  if (/^is\s+empty$/.test(expr) || /^exists$/.test(expr)) return true;
  const opMatch = /^(before|on or before|on or after|after|on)\s+(.+)$/.exec(
    expr,
  );
  const dateToken = opMatch ? opMatch[2] : expr;
  return parseDate(dateToken, now) !== null;
}

/** Greedy value filter. Prefer the shortest value whose remainder tokenizes
 *  as instructions; otherwise the value runs to the end of the line. */
function matchValueChunk(
  rest: string,
  now: Date,
): { chunk: string; rest: string } | null {
  const m = VALUE_INSTRUCTION_PREFIX_RE.exec(rest);
  if (!m) return null;
  const valueText = rest.slice(m[0].length);
  const tokens: Array<{ start: number; end: number }> = [];
  for (const tm of valueText.matchAll(/\S+/g)) {
    tokens.push({ start: tm.index, end: tm.index + tm[0].length });
  }
  for (let k = 1; k < tokens.length; k++) {
    const remainder = rest.slice(m[0].length + tokens[k].start).trim();
    if (splitInstructionChunks(remainder, now) !== null) {
      const cut = m[0].length + tokens[k - 1].end;
      return { chunk: rest.slice(0, cut), rest: remainder };
    }
  }
  return { chunk: rest, rest: "" };
}

function parseStatusFilter(rest: string, state: ParserState): boolean {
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

function parsePriorityFilter(rest: string, state: ParserState): boolean {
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

function parseDateFilter(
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

function parseTextFilter(rest: string, state: ParserState): boolean {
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

function parseRecurrenceFilter(rest: string, state: ParserState): boolean {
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

function parseDependencyFilter(rest: string, state: ParserState): boolean {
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

const SORT_FIELDS: Record<string, string> = {
  due: "due",
  priority: "priority",
  urgency: "urgency",
  status: "status",
  "status.type": "status",
  description: "description",
  path: "path",
  filename: "path",
  scheduled: "scheduled",
  start: "start",
  created: "created",
  happens: "happens",
  line: "line",
};

function parseSortLine(rest: string, state: ParserState): boolean {
  const m = rest.match(/^sort\s+by\s+([\w.]+)(\s+reverse)?$/);
  if (!m) return false;
  const engineField = SORT_FIELDS[m[1].toLowerCase()];
  if (!engineField) {
    state.unsupported.push(`unsupported sort: ${m[1]}`);
    return true;
  }
  state.sorts.push({ field: engineField, reverse: Boolean(m[2]) });
  return true;
}

const GROUP_FIELDS: Record<string, string> = {
  status: "status",
  "status.name": "status",
  "status.type": "status",
  due: "due",
  scheduled: "scheduled",
  start: "start",
  created: "created",
  priority: "priority",
  urgency: "urgency",
  path: "path",
  filename: "path",
  recurrence: "recurrence",
};

function parseGroupLine(rest: string, state: ParserState): boolean {
  const m = rest.match(/^group\s+by\s+([\w.]+)$/);
  if (!m) return false;
  const engineField = GROUP_FIELDS[m[1].toLowerCase()];
  if (!engineField) {
    state.unsupported.push(`unsupported group: ${m[1]}`);
    return true;
  }
  state.groups.push(engineField);
  return true;
}

function parseLimitLine(rest: string, state: ParserState): boolean {
  const m = rest.match(/^limit\s+(\d+)$/);
  if (!m) return false;
  state.limit = Number(m[1]);
  return true;
}

type TaskDisplayFlag = Exclude<keyof TaskDisplayOptions, "view">;

const DISPLAY_OPTIONS: Record<string, TaskDisplayFlag> = {
  "hide priority": "hidePriority",
  "hide due date": "hideDue",
  "hide scheduled date": "hideScheduled",
  "hide start date": "hideStart",
  "hide created date": "hideCreated",
  "hide recurrence rule": "hideRecurrence",
  "hide tags": "hideTags",
  "hide task count": "hideTaskCount",
  "hide toolbar": "hideToolbar",
  "show urgency": "showUrgency",
};

function parseDisplayLine(rest: string, state: ParserState): boolean {
  const line = rest.trim().toLowerCase();
  if (line === "full mode") {
    // Full mode = default display: every hide flag off (inverse of short
    // mode, which turns some on). Snapshotting the default keeps the anchor
    // columns (start/created/recurrence) re-enabled too.
    state.display = { ...DEFAULT_TASK_DISPLAY };
    return true;
  }
  if (line === "short mode") {
    state.display.shortMode = true;
    state.display.hidePriority = true;
    state.display.hideScheduled = true;
    state.display.hideRecurrence = true;
    state.display.hideTags = true;
    return true;
  }
  if (line === "view table" || line === "view list") {
    state.display.view = line === "view table" ? "table" : "list";
    return true;
  }
  const key = DISPLAY_OPTIONS[line];
  if (!key) return false;
  state.display[key] = true;
  return true;
}

function unquote(s: string): string {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1);
  }
  return s;
}
