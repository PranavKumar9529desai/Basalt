export interface FuzzyMatchResult<T> {
  item: T;
  score: number;
  indices: number[];
}

export function fuzzyMatch<T>(
  items: T[],
  query: string,
  getText: (item: T) => string,
): FuzzyMatchResult<T>[] {
  const needle = query.replace(/\s+/g, "").toLocaleLowerCase();
  if (!needle) return items.map((item) => ({ item, score: 0, indices: [] }));

  const results: FuzzyMatchResult<T>[] = [];
  for (const item of items) {
    const text = getText(item);
    const lower = text.toLocaleLowerCase();
    const exact = lower === needle;
    const prefix = lower.startsWith(needle);
    let indices: number[] = [];
    let score = 0;

    if (exact || prefix) {
      indices = Array.from({ length: needle.length }, (_, index) => index);
      score = exact ? 10_000 + needle.length : 8_000 + needle.length;
    } else {
      let queryIndex = 0;
      let previous = -2;
      let boundaryMatches = 0;
      let gaps = 0;
      for (let i = 0; i < lower.length && queryIndex < needle.length; i++) {
        if (lower[i] !== needle[queryIndex]) continue;
        const boundary = i === 0 || /[\s:._/-]/.test(text[i - 1] ?? "") || (text[i] === text[i].toLocaleUpperCase() && text[i] !== text[i].toLocaleLowerCase());
        indices.push(i);
        if (boundary) boundaryMatches++;
        if (previous >= 0) gaps += i - previous - 1;
        previous = i;
        queryIndex++;
      }
      if (queryIndex !== needle.length) continue;
      score = boundaryMatches >= 2
        ? 5_000 + boundaryMatches * 100 - gaps
        : 1_000 + needle.length * 10 - gaps;
      if (lower.includes(needle)) score += 2_000;
    }

    results.push({ item, score, indices });
  }
  return results.sort((a, b) => b.score - a.score);
}
