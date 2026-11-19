/**
 * Compatibility shim: the canonical glyph tables now live in `./glyphs`.
 * Existing imports from this path keep the same exports.
 */
export { COMMAND_GLYPHS } from "./glyphs/paths";
export type { CommandGlyphElement, CommandGlyphName } from "./glyphs/paths";
export { COMMAND_ICON_GLYPHS } from "./glyphs/names";
export type { GlyphCommandIconName as CommandIconName } from "./glyphs/names";
