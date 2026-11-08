/**
 * Match enumeration for the find panel's live counter. CodeMirror's own search
 * extension only decorates the viewport; the counter needs every match, so we
 * scan the document with the same `SearchQuery` cursor the commands use.
 *
 * Bounded on purpose: a pathological query on a huge note must never freeze
 * the keystroke path. The scan stops at `limit` matches or `budgetMs`, and the
 * caller renders the count as a floor (`1000+`).
 */
import type { SearchQuery } from "@codemirror/search";
import type { EditorState } from "@codemirror/state";

export interface MatchRange {
  from: number;
  to: number;
}

export interface MatchIndex {
  ranges: MatchRange[];
  /** True when the scan stopped early — the count is a lower bound. */
  truncated: boolean;
}

export const MATCH_SCAN_LIMIT = 10_000;
const TIME_BUDGET_MS = 12;
const BUDGET_CHECK_EVERY = 256;

/**
 * CM's `SearchCursor` normalizes each code point and is therefore linear with a
 * large constant: an 820k-char note costs ~170ms per scan. Above this size the
 * scan is sliced across macrotasks so keystrokes never block on the counter;
 * each slice stays below one frame even on a slow machine.
 */
const SYNC_SCAN_LIMIT = 8_000;
const CHUNK_SIZE = 12_000;
const REGEX_DEBOUNCE_MS = 120;

export function collectMatches(
  state: EditorState,
  query: SearchQuery,
  limit = MATCH_SCAN_LIMIT,
  budgetMs = TIME_BUDGET_MS,
): MatchIndex {
  if (!query.valid || query.search.length === 0) {
    return { ranges: [], truncated: false };
  }

  const ranges: MatchRange[] = [];
  const cursor = query.getCursor(state);
  const startedAt = performance.now();
  let scanned = 0;

  for (;;) {
    const next = cursor.next();
    if (next.done) break;
    ranges.push({ from: next.value.from, to: next.value.to });
    if (ranges.length >= limit) return { ranges, truncated: true };
    scanned += 1;
    if (scanned % BUDGET_CHECK_EVERY === 0 && performance.now() - startedAt > budgetMs) {
      return { ranges, truncated: true };
    }
  }

  return { ranges, truncated: false };
}

/** Index of the match containing `[from, to)`, or -1. Ranges are doc-ordered. */
export function indexOfMatch(
  ranges: readonly MatchRange[],
  from: number,
  to: number,
): number {
  let lo = 0;
  let hi = ranges.length - 1;
  let candidate = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ranges[mid].from <= from) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidate < 0) return -1;
  const range = ranges[candidate];
  return from >= range.from && to <= range.to ? candidate : -1;
}

/**
 * Nearest match at or after `pos`: a match containing `pos` wins, otherwise the
 * next one, wrapping to the first when the caret is past the last match. Always
 * returns a valid index when ranges exist.
 */
export function firstMatchIndexFrom(
  ranges: readonly MatchRange[],
  pos: number,
): number {
  let lo = 0;
  let hi = ranges.length;

  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ranges[mid].from <= pos) lo = mid + 1;
    else hi = mid;
  }

  if (lo < ranges.length && ranges[lo].from === pos) return lo;
  if (lo > 0 && ranges[lo - 1].to > pos) return lo - 1;
  return lo < ranges.length ? lo : 0;
}

export interface MatchScanOptions {
  limit?: number;
  onMatches: (index: MatchIndex) => void;
}

export interface MatchScan {
  cancel(): void;
}

/**
 * Cancellable match scan. Small documents (and every test fixture) resolve
 * synchronously; large documents are walked one chunk per macrotask.
 *
 * Plain-text queries are chunked with an overlap wide enough to catch a match
 * that starts near a boundary. Regex queries are NOT chunked — slicing text
 * changes `^`/`$`/lookbehind semantics — so they run whole after a short
 * debounce instead.
 */
export function scanMatches(
  state: EditorState,
  query: SearchQuery,
  options: MatchScanOptions,
): MatchScan {
  const limit = options.limit ?? MATCH_SCAN_LIMIT;
  if (!query.valid || query.search.length === 0) {
    options.onMatches({ ranges: [], truncated: false });
    return NOOP_SCAN;
  }

  if (state.doc.length <= SYNC_SCAN_LIMIT) {
    options.onMatches(collectMatches(state, query, limit));
    return NOOP_SCAN;
  }

  if (query.regexp) {
    const timer = setTimeout(() => {
      options.onMatches(collectMatches(state, query, limit));
    }, REGEX_DEBOUNCE_MS);
    return { cancel: () => clearTimeout(timer) };
  }

  const ranges: MatchRange[] = [];
  const docLength = state.doc.length;
  const overlap = Math.max(256, query.search.length * 2 + 16);
  let pos = 0;
  let truncated = false;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const step = (): void => {
    timer = undefined;
    if (cancelled) return;

    const end = Math.min(docLength, pos + CHUNK_SIZE);
    const cursor = query.getCursor(state, pos, Math.min(docLength, end + overlap));
    for (;;) {
      const next = cursor.next();
      if (next.done) break;
      const { from, to } = next.value;
      if (from >= end) break;
      if (from >= pos) ranges.push({ from, to });
      if (ranges.length >= limit) {
        truncated = true;
        break;
      }
    }

    pos = end;
    if (truncated || pos >= docLength) {
      options.onMatches({ ranges, truncated });
      return;
    }
    timer = setTimeout(step, 0);
  };

  timer = setTimeout(step, 0);

  return {
    cancel() {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

const NOOP_SCAN: MatchScan = { cancel() {} };
