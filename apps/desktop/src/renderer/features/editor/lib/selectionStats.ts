import type { Text } from "@codemirror/state";

export interface SelectionStats {
  words: number;
  characters: number;
}

/**
 * Word/char counts matching better-word-count StatUtils semantics:
 * whitespace-split words with empty tokens ignored, raw character length.
 * Zero-allocation word counting: scans word boundaries without array allocations.
 */
export function computeSelectionStats(input: string | Text): SelectionStats {
  if (typeof input === "string") {
    let words = 0;
    const re = /\S+/g;
    while (re.exec(input) !== null) {
      words++;
    }
    return {
      words,
      characters: input.length,
    };
  }

  let words = 0;
  const re = /\S+/g;
  for (const line of input.iterLines()) {
    re.lastIndex = 0;
    while (re.exec(line) !== null) {
      words++;
    }
  }
  return {
    words,
    characters: input.length,
  };
}
