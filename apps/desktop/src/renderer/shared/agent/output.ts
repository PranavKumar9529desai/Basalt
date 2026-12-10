/**
 * Structural clamping for tool output. Structural, never byte-level: a slice of
 * a JSON string is invalid JSON, and a silent truncation reads as completeness.
 */

/** Rows returned per list tool unless the caller asks for fewer. */
export const MAX_ROWS = 50;
/** Characters returned by a text tool such as `read_note`. */
export const MAX_TEXT_CHARS = 16_000;

export interface ClampedList<T> {
  items: T[];
  total: number;
  truncated: boolean;
}

/** Non-negative integer, so `limit: -1` cannot mean "all but the last row". */
function rowBudget(max: number | undefined): number {
  if (max === undefined || !Number.isFinite(max)) return MAX_ROWS;
  return Math.max(0, Math.floor(max));
}

export function clampList<T>(items: readonly T[], max?: number): ClampedList<T> {
  // A caller-supplied limit can narrow the budget, never raise it past MAX_ROWS:
  // the budget is a token bound, and `limit: 100000` must not defeat it.
  const budget = Math.min(rowBudget(max), MAX_ROWS);
  if (items.length <= budget) {
    return { items: [...items], total: items.length, truncated: false };
  }
  return { items: items.slice(0, budget), total: items.length, truncated: true };
}

export function clampText(
  text: string,
  max = MAX_TEXT_CHARS,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return {
    text: `${text.slice(0, max)}\n… [truncated: ${text.length - max} more characters; request a line range]`,
    truncated: true,
  };
}

export interface LineRange {
  text: string;
  firstLine: number;
  lastLine: number;
  totalLines: number;
  /** True when `startLine` is past the end, so the empty text is a fact, not a bug. */
  pastEnd: boolean;
}

/** 1-based inclusive line range. Line numbers come from the agent, so clamp them. */
export function sliceLines(text: string, startLine?: number, endLine?: number): LineRange {
  const lines = text.split("\n");
  const total = lines.length;
  const first = Math.max(Math.trunc(startLine ?? 1), 1);
  if (first > total) {
    return { text: "", firstLine: first, lastLine: total, totalLines: total, pastEnd: true };
  }
  const last = Math.min(Math.max(Math.trunc(endLine ?? total), first), total);
  return {
    text: lines.slice(first - 1, last).join("\n"),
    firstLine: first,
    lastLine: last,
    totalLines: total,
    pastEnd: false,
  };
}
