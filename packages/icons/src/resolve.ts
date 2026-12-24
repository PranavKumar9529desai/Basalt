import { COMMAND_ICON_GLYPHS, type GlyphName, type ObsidianGlyphName } from "./glyphs";
import { type CustomIconName } from "./customIcons";
import { resolveIconTarget } from "./target";

export type IconName =
  | GlyphName
  | keyof typeof COMMAND_ICON_GLYPHS
  | CustomIconName
  | ObsidianGlyphName;

/** Resolves any accepted icon name to its canonical registry name. */
export function resolveIconName(
  name: string | undefined,
): IconName | undefined {
  const target = resolveIconTarget(name);
  return target ? (target.name as IconName) : undefined;
}
