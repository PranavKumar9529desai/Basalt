import { parseDate } from "./dates";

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
