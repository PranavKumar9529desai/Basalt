import type { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";

/** Fast O(1) indexed lookup for fenced code block languages. */
const languageMap = new Map<string, LanguageDescription>();

for (const lang of languages) {
  languageMap.set(lang.name.toLowerCase(), lang);
  for (const alias of lang.alias) {
    languageMap.set(alias.toLowerCase(), lang);
  }
}

/**
 * Match a fenced code block's info string to a LanguageDescription in O(1) time,
 * avoiding linear iteration over 100+ language descriptions per code block.
 */
export function matchCodeLanguage(info: string): LanguageDescription | null {
  const token = info.trim().split(/\s+/)[0]?.toLowerCase();
  if (!token) return null;
  return languageMap.get(token) ?? null;
}
