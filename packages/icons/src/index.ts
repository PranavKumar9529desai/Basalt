/**
 * @workspace/icons — pure icon geometry, semantic name resolution, and DOM SVG
 * creation. React rendering stays in `@workspace/ui/components/icons`.
 */
export {
  GLYPHS,
  COMMAND_GLYPHS,
  TABLER_GLYPHS,
  LUCIDE_ONLY_GLYPHS,
  OBSIDIAN_GLYPHS,
  COMMAND_ICON_GLYPHS,
  ICON_ALIASES,
  findDuplicateIconAliases,
} from "./glyphs";
export type {
  GlyphName,
  CommandGlyphElement,
  CommandGlyphName,
  GlyphCommandIconName,
  LegacyIconName,
  ObsidianGlyphName,
} from "./glyphs";

export { DEFAULT_ICON_FRAME } from "./geometry";
export type { IconPart, IconFrame, IconGeometry } from "./geometry";

export {
  STATIC_CUSTOM_ICONS,
  CUSTOM_ICON_FRAMES,
  CUSTOM_ICON_ALIASES,
  customIconParts,
} from "./customIcons";
export type {
  CustomSvgPart,
  StaticCustomIconName,
  CustomIconAliasName,
  TabNumberIconName,
  CustomIconName,
} from "./customIcons";

export { resolveIconTarget } from "./target";
export { resolveIconName } from "./resolve";
export type { IconName } from "./resolve";

export { createIconSvg, createIconMaskImage } from "./dom";
export type { IconOptions } from "./dom";

export { createDockToggleIcon } from "./special";
