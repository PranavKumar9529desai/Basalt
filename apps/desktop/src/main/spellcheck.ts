export interface SpellcheckSessionLike {
  availableSpellCheckerLanguages: string[];
  getSpellCheckerLanguages(): string[];
  setSpellCheckerLanguages(languages: string[]): void;
  addWordToSpellCheckerDictionary(word: string): boolean;
}

/**
 * Resolve the effective Chromium spellcheck language tags for Windows/Linux:
 * 1. If `requested` has any tag matching `available` (case-insensitively), use those.
 * 2. Otherwise fall back to `locale` (exact or language-prefix match in `available`).
 * 3. Otherwise fall back to `"en-US"` if available, or the first available tag.
 */
export function resolveSpellcheckLanguages(
  requested: readonly string[] | undefined,
  available: readonly string[],
  locale: string,
): string[] {
  if (available.length === 0) return [];

  const byLower = new Map<string, string>();
  for (const tag of available) {
    byLower.set(tag.toLowerCase(), tag);
  }

  const matchedRequested: string[] = [];
  const seen = new Set<string>();
  for (const raw of requested ?? []) {
    const canonical = byLower.get(raw.trim().toLowerCase());
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical);
      matchedRequested.push(canonical);
    }
  }
  if (matchedRequested.length > 0) {
    return matchedRequested;
  }

  const normalizedLocale = locale.trim().toLowerCase();
  if (normalizedLocale) {
    const exact = byLower.get(normalizedLocale);
    if (exact) return [exact];
    const baseLang = normalizedLocale.split(/[-_]/)[0];
    if (baseLang) {
      const prefixMatch = available.find(
        (tag) => tag.toLowerCase().split(/[-_]/)[0] === baseLang,
      );
      if (prefixMatch) return [prefixMatch];
    }
  }

  const enUs = byLower.get("en-us");
  return enUs ? [enUs] : [available[0]];
}

/**
 * Apply spellcheck languages to `session` on Windows and Linux.
 * On macOS (`darwin`), Chromium delegates to the native Apple SpellChecker,
 * so `setSpellCheckerLanguages` is skipped.
 */
export function applySessionSpellcheckLanguages(
  spellSession: SpellcheckSessionLike,
  platform: string,
  requested: readonly string[] | undefined,
  locale: string,
): string[] {
  if (platform === "darwin") {
    return spellSession.getSpellCheckerLanguages();
  }
  const resolved = resolveSpellcheckLanguages(
    requested,
    spellSession.availableSpellCheckerLanguages,
    locale,
  );
  if (resolved.length > 0) {
    spellSession.setSpellCheckerLanguages(resolved);
  }
  return spellSession.getSpellCheckerLanguages();
}
