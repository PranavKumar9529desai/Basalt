export interface FuzzyMatchResult<T> {
  item: T;
  score: number;
  indices: number[];
}

function foldWithOffsets(text: string): { value: string; offsets: number[] } {
  let value = "";
  const offsets: number[] = [];
  let sourceOffset = 0;
  for (const character of text) {
    const folded = character.toLocaleLowerCase();
    for (let index = 0; index < folded.length; index++) {
      value += folded[index];
      offsets.push(sourceOffset);
    }
    sourceOffset += character.length;
  }
  return { value, offsets };
}

function uniqueOffsets(offsets: number[]): number[] {
  return offsets.filter((offset, index) => index === 0 || offset !== offsets[index - 1]);
}

export function fuzzyMatch<T>(
  items: T[],
  query: string,
  getText: (item: T) => string,
): FuzzyMatchResult<T>[] {
  const phrase = foldWithOffsets(query.trim()).value;
  if (!phrase) return items.map((item) => ({ item, score: 0, indices: [] }));
  const compact = phrase.replace(/\s+/g, "");
  const results: FuzzyMatchResult<T>[] = [];

  for (const item of items) {
    const text = getText(item);
    const folded = foldWithOffsets(text);
    const exact = folded.value === phrase;
    const prefix = folded.value.startsWith(phrase);
    let indices: number[];
    let score: number;

    if (exact || prefix) {
      indices = uniqueOffsets(folded.offsets.slice(0, phrase.length));
      score = (exact ? 10_000 : 8_000) + phrase.length;
    } else {
      const substringStart = phrase.includes(" ") ? folded.value.indexOf(phrase) : -1;
      if (substringStart >= 0) {
        indices = uniqueOffsets(folded.offsets.slice(substringStart, substringStart + phrase.length));
        score = 7_000 + phrase.length;
      } else {
        let queryIndex = 0;
        let previous = -1;
        let boundaryMatches = 0;
        let gaps = 0;
        indices = [];
        for (let index = 0; index < folded.value.length && queryIndex < compact.length; index++) {
          if (folded.value[index] !== compact[queryIndex]) continue;
          const sourceIndex = folded.offsets[index] ?? 0;
          const character = text[sourceIndex] ?? "";
          const previousCharacter = sourceIndex > 0 ? text[sourceIndex - 1] ?? "" : "";
          const boundary = sourceIndex === 0 || /[\s:._/-]/.test(previousCharacter) ||
            (character === character.toLocaleUpperCase() && character !== character.toLocaleLowerCase());
          if (indices[indices.length - 1] !== sourceIndex) indices.push(sourceIndex);
          if (boundary) boundaryMatches++;
          if (previous >= 0) gaps += sourceIndex - previous - 1;
          previous = sourceIndex;
          queryIndex++;
        }
        if (queryIndex !== compact.length) continue;
        score = boundaryMatches >= 2
          ? 5_000 + boundaryMatches * 100 - gaps
          : 1_000 + compact.length * 10 - gaps;
      }
    }

    results.push({ item, score, indices });
  }

  return results.sort((a, b) => b.score - a.score);
}
