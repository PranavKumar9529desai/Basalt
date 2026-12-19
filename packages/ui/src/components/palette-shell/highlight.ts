/**
 * Pure highlight-index computation shared by the React `HighlightedText`
 * consumer and the imperative prompt rows.
 */

/** Maps UTF-8 byte offsets (Rust match indices) to UTF-16 code-unit offsets. */
export function byteOffsetsToUnitOffsets(
  text: string,
  byteOffsets: readonly number[],
): number[] {
  const unitByByte: number[] = [];
  let bytes = 0;
  for (let unit = 0; unit < text.length;) {
    const cp = text.codePointAt(unit) ?? 0;
    unitByByte[bytes] = unit;
    bytes += cp > 0xffff ? 4 : cp > 0x7f ? 2 : 1;
    unit += cp > 0xffff ? 2 : 1;
  }
  const hits: number[] = [];
  for (const b of byteOffsets) {
    const unit = unitByByte[b];
    if (unit !== undefined) hits.push(unit);
  }
  return hits;
}

/** Leftmost greedy subsequence indices of `query` in `text`, or null. */
export function matchIndices(text: string, query: string): number[] | null {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  if (!lowerQuery) return null;
  const indices: number[] = [];
  let from = 0;
  for (const ch of lowerQuery) {
    const idx = lowerText.indexOf(ch, from);
    if (idx === -1) return null;
    indices.push(idx);
    from = idx + 1;
  }
  return indices;
}

export interface HighlightSource {
  text: string;
  query?: string;
  indices?: readonly number[];
  indexUnit?: "utf8" | "utf16";
}

/** Resolves the character offsets to emphasize for one text run. */
export function resolveHighlightHits({
  text,
  query,
  indices,
  indexUnit = "utf8",
}: HighlightSource): readonly number[] | null {
  if (indices && indices.length > 0) {
    return indexUnit === "utf16"
      ? [...indices]
      : byteOffsetsToUnitOffsets(text, indices);
  }
  return query ? matchIndices(text, query) : null;
}

export interface HighlightRun {
  text: string;
  hit: boolean;
}

/** Splits text into alternating plain and matched runs. */
export function highlightRuns(
  text: string,
  hits: readonly number[] | null,
): HighlightRun[] {
  if (!hits) return [{ text, hit: false }];
  const runs: HighlightRun[] = [];
  let run = "";
  let inHit = false;
  let k = 0;
  const flush = () => {
    if (!run) return;
    runs.push({ text: run, hit: inHit });
    run = "";
  };
  for (let i = 0; i < text.length; i++) {
    const isHit = hits[k] === i;
    if (isHit) k += 1;
    if (isHit !== inHit) {
      flush();
      inHit = isHit;
    }
    run += text[i];
  }
  flush();
  return runs;
}
