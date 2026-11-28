/**
 * The one glyph registry for the whole app. Geometry lives in `paths.ts` and
 * `tabler.ts`; semantic names in `names.ts`. Every icon surface — React
 * components, command metadata, and editor DOM widgets — reads from here.
 */
import { COMMAND_GLYPHS } from "./paths";
import { TABLER_GLYPHS } from "./tabler";
import { LUCIDE_ONLY_GLYPHS } from "./lucide";

export { COMMAND_GLYPHS } from "./paths";
export { TABLER_GLYPHS } from "./tabler";
export { LUCIDE_ONLY_GLYPHS } from "./lucide";
export type { CommandGlyphElement, CommandGlyphName } from "./paths";
export { COMMAND_ICON_GLYPHS } from "./names";
export type { GlyphCommandIconName } from "./names";
export { ICON_ALIASES, findDuplicateIconAliases } from "./aliases";
export type { LegacyIconName } from "./aliases";

export const GLYPHS = {
  ...COMMAND_GLYPHS,
  ...TABLER_GLYPHS,
  ...LUCIDE_ONLY_GLYPHS,
} as const;

export type GlyphName = keyof typeof GLYPHS;

/** Inner markup for a glyph, for editor widgets that build DOM from strings. */
export function glyphMarkup(name: GlyphName): string {
  return GLYPHS[name]
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([key, value]) => `${key}="${value}"`)
          .join(" ")}></${tag}>`,
    )
    .join("");
}

/** Complete `<svg>` string with the app's stroke geometry. */
export function glyphSvg(name: GlyphName, size = 16, stroke = 2): string {
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true">${glyphMarkup(name)}</svg>`
  );
}
