import { GLYPHS, COMMAND_ICON_GLYPHS, ICON_ALIASES, type GlyphName } from "./glyphs";
import {
  CUSTOM_ICON_ALIASES,
  customIconParts,
  type CustomIconAliasName,
} from "./customIcons";
import { OBSIDIAN_GLYPH_MARKUP, type ObsidianGlyphName } from "./ObsidianIcons";

export type ResolvedIcon =
  | { kind: "glyph"; name: GlyphName }
  | { kind: "custom"; name: string }
  | { kind: "obsidian"; name: ObsidianGlyphName };

const ALIAS_LOOKUP = new Map<string, string>(ICON_ALIASES);

/** The one ordered path: documented alias, custom glyph, command name, geometry. */
export function resolveIconTarget(name: string | undefined): ResolvedIcon | undefined {
  if (!name) return undefined;
  const key = ALIAS_LOOKUP.get(name) ?? name;
  if (key in CUSTOM_ICON_ALIASES) {
    const glyph = CUSTOM_ICON_ALIASES[key as CustomIconAliasName];
    return glyph in GLYPHS ? { kind: "glyph", name: glyph as GlyphName } : undefined;
  }
  if (customIconParts(key)) {
    return { kind: "custom", name: key };
  }
  const glyph = (COMMAND_ICON_GLYPHS as Record<string, string | undefined>)[key] ?? key;
  if (glyph in GLYPHS) {
    return { kind: "glyph", name: glyph as GlyphName };
  }
  if (key in OBSIDIAN_GLYPH_MARKUP) {
    return { kind: "obsidian", name: key as ObsidianGlyphName };
  }
  return undefined;
}
