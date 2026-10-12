export interface SelectionStats {
  words: number;
  characters: number;
}

/**
 * Word/char counts matching better-word-count StatUtils semantics:
 * whitespace-split words with empty tokens ignored, raw character length.
 */
export function computeSelectionStats(text: string): SelectionStats {
  const trimmed = text.trim();
  return {
    words: trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length,
    characters: text.length,
  };
}
