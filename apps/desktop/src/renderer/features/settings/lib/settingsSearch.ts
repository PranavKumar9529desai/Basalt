import type { SettingSectionDef } from "../types";
import { CORE_SPECS, specMatches } from "./specs";

/** Number of name/description/spec matches inside one section for a query. */
export function sectionHitCount(section: SettingSectionDef, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 0;
  let count = section.label.toLowerCase().includes(q) ? 1 : 0;
  const specs = section.specs ?? CORE_SPECS[section.id] ?? [];
  for (const spec of specs) {
    if (specMatches(spec, q)) count += 1;
  }
  return count;
}

/** First enabled section with at least one hit, or null. */
export function firstMatchingSection(
  sections: readonly SettingSectionDef[],
  rawQuery: string,
): SettingSectionDef | null {
  if (!rawQuery.trim()) return null;
  return sections.find((section) => sectionHitCount(section, rawQuery) > 0) ?? null;
}
