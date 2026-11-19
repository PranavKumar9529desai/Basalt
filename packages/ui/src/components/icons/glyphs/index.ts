/**
 * Reusable glyph registry for command surfaces.
 *
 * Adding a glyph: drop its `[tag, attrs]` geometry into `COMMAND_GLYPHS` in
 * `paths.ts`, give it a semantic entry in `COMMAND_ICON_GLYPHS` in `names.ts`,
 * then render it with `<CommandIcon name="your-name" />` from
 * `@workspace/ui/components/icons`. This barrel re-exports both tables and
 * their types; existing `command-glyphs.ts` imports keep working.
 */
export { COMMAND_GLYPHS } from "./paths";
export type { CommandGlyphElement, CommandGlyphName } from "./paths";
export { COMMAND_ICON_GLYPHS } from "./names";
export type { GlyphCommandIconName } from "./names";
