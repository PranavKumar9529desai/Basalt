import type { Highlight } from "../types";

/** Runs for one snippet with match offsets mapped into the returned text. */
export function windowSnippet(
  text: string,
  highlights: Highlight[],
): { text: string; highlights: Highlight[] } {
  const valid = highlights
    .filter((h) => h.start < h.end && h.start < text.length && h.end > 0)
    .sort((a, b) => a.start - b.start);
  const first = valid[0];
  if (!first || first.start <= 36) {
    return { text, highlights: valid };
  }
  let start = Math.max(0, first.start - 24);
  if (start > 0) {
    const code = text.charCodeAt(start);
    if (code >= 0xdc00 && code <= 0xdfff) start -= 1;
  }
  const prefix = start > 0 ? "…" : "";
  const shift = prefix.length - start;
  return {
    text: `${prefix}${text.slice(start)}`,
    highlights: valid
      .map((h) => ({
        start: Math.max(prefix.length, h.start + shift),
        end: h.end + shift,
      }))
      .filter((h) => h.end > h.start),
  };
}

/** Clean markdown syntax from one matched line for plain prose snippets. */
export function cleanMarkdownSnippet(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, "")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/^\s*\d+[.)]\s+/, "")
    .replace(/^\s*\[[ xX]\]\s+/, "")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/\s+\^[A-Za-z0-9-]{4,}\s*$/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(
      /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
      (_m, target: string, alias?: string) => alias || target,
    )
    .trim();
}

/** Exact case-insensitive occurrences of the query inside a title. */
export function exactTitleHighlights(title: string, query: string): Highlight[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hay = title.toLowerCase();
  const ranges: Highlight[] = [];
  let from = 0;
  while (from < hay.length) {
    const idx = hay.indexOf(needle, from);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + needle.length });
    from = idx + needle.length;
  }
  return ranges;
}

/** Leftmost greedy subsequence indices of the query in `text`. */
export function queryMatchIndices(text: string, query: string): number[] {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.trim().toLowerCase();
  if (!lowerQuery) return [];
  const hits: number[] = [];
  let from = 0;
  for (const ch of lowerQuery) {
    const idx = lowerText.indexOf(ch, from);
    if (idx === -1) return [];
    hits.push(idx);
    from = idx + 1;
  }
  return hits;
}
