/** One slice of a highlighted excerpt: matched text or surrounding prose. */
export interface HighlightSegment {
  text: string;
  match: boolean;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Split text around every case-insensitive occurrence of matchText.
 * The scan runs on the original text, so a character whose lowercase form
 * changes length (e.g. dotted capital I) cannot shift segment boundaries.
 */
export function highlightSegments(
  text: string,
  matchText: string | null | undefined,
): HighlightSegment[] {
  if (!matchText) return [{ text, match: false }];
  const pattern = new RegExp(escapeRegExp(matchText), "gi");
  const segments: HighlightSegment[] = [];
  let from = 0;
  for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
    const at = found.index;
    if (at > from) segments.push({ text: text.slice(from, at), match: false });
    segments.push({ text: found[0], match: true });
    from = at + found[0].length;
    if (found[0].length === 0) pattern.lastIndex += 1;
  }
  if (segments.length === 0) return [{ text, match: false }];
  if (from < text.length)
    segments.push({ text: text.slice(from), match: false });
  return segments;
}
