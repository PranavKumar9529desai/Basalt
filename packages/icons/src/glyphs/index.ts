/**
 * The one glyph registry for the whole app. Geometry lives in `paths.ts`,
 * `tabler.ts`, `lucide.ts` and `obsidian.ts`; semantic names in `names.ts`.
 * Every icon surface — React adapters, command metadata, and imperative DOM
 * widgets — reads from this registry.
 */
import { COMMAND_GLYPHS } from "./paths";
import { TABLER_GLYPHS } from "./tabler";
import { LUCIDE_ONLY_GLYPHS } from "./lucide";
import { OBSIDIAN_GLYPHS } from "./obsidian";

export { COMMAND_GLYPHS } from "./paths";
export { TABLER_GLYPHS } from "./tabler";
export { LUCIDE_ONLY_GLYPHS } from "./lucide";
export { OBSIDIAN_GLYPHS } from "./obsidian";
export type { CommandGlyphElement, CommandGlyphName } from "./paths";
export { COMMAND_ICON_GLYPHS } from "./names";
export type { GlyphCommandIconName } from "./names";
export { ICON_ALIASES, findDuplicateIconAliases } from "./aliases";
export type { LegacyIconName } from "./aliases";
export type { ObsidianGlyphName } from "./obsidian";

/**
 * Canonical geometry table. Later sources win when source tables overlap:
 * hand-authored command/Obsidian geometry is authoritative over legacy
 * Tabler geometry for the same semantic name.
 */
export const GLYPHS = {
  ...TABLER_GLYPHS,
  ...LUCIDE_ONLY_GLYPHS,
  ...COMMAND_GLYPHS,
  ...OBSIDIAN_GLYPHS,
} as const;

export type GlyphName = keyof typeof GLYPHS;
