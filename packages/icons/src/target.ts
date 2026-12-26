import {
  GLYPHS,
  COMMAND_ICON_GLYPHS,
  ICON_ALIASES,
} from "./glyphs";
import {
  CUSTOM_ICON_ALIASES,
  CUSTOM_ICON_FRAMES,
  STATIC_CUSTOM_ICONS,
  customIconParts,
} from "./customIcons";
import {
  DEFAULT_ICON_FRAME,
  type IconGeometry,
  type IconPart,
} from "./geometry";

function frameFor(name: string): IconGeometry["frame"] {
  return {
    ...DEFAULT_ICON_FRAME,
    ...CUSTOM_ICON_FRAMES[name],
  };
}

function makeTarget(
  name: string,
  parts: readonly IconPart[],
  frame = frameFor(name),
): IconGeometry {
  return { name, parts, frame };
}

function customTargetFor(name: string): IconGeometry | undefined {
  if (!Object.hasOwn(STATIC_CUSTOM_ICONS, name) && !/^tab-[1-9]$/.test(name)) {
    return undefined;
  }
  const parts = customIconParts(name);
  return parts
    ? makeTarget(name, parts as readonly IconPart[])
    : undefined;
}

function geometryTargetFor(name: string): IconGeometry | undefined {
  if (!Object.hasOwn(GLYPHS, name)) return undefined;
  return makeTarget(
    name,
    GLYPHS[name as keyof typeof GLYPHS] as readonly IconPart[],
  );
}

function customAliasTargetFor(name: string): IconGeometry | undefined {
  if (!Object.hasOwn(CUSTOM_ICON_ALIASES, name)) return undefined;
  const mappedName = CUSTOM_ICON_ALIASES[
    name as keyof typeof CUSTOM_ICON_ALIASES
  ];
  return geometryTargetFor(mappedName) ?? customTargetFor(mappedName);
}

function commandGlyphTargetFor(name: string): IconGeometry | undefined {
  if (!Object.hasOwn(COMMAND_ICON_GLYPHS, name)) return undefined;
  const glyphName =
    COMMAND_ICON_GLYPHS[name as keyof typeof COMMAND_ICON_GLYPHS];
  return geometryTargetFor(glyphName) ?? customTargetFor(glyphName);
}

function directTargetFor(name: string): IconGeometry | undefined {
  return (
    customTargetFor(name) ??
    customAliasTargetFor(name) ??
    commandGlyphTargetFor(name) ??
    geometryTargetFor(name)
  );
}

function aliasTargetFor(
  name: string,
  beforeIndex: number,
  seen: Set<string>,
): IconGeometry | undefined {
  if (seen.has(name)) return undefined;
  seen.add(name);
  for (let index = 0; index < beforeIndex; index += 1) {
    const [alias, targetName] = ICON_ALIASES[index];
    if (alias !== name) continue;
    const target =
      directTargetFor(targetName) ??
      aliasTargetFor(targetName, index, seen);
    if (target) return target;
  }
  return undefined;
}

/** Resolves any accepted icon name to its canonical geometry. */
export function resolveIconTarget(
  name: string | undefined,
): IconGeometry | undefined {
  if (!name) return undefined;
  return (
    directTargetFor(name) ??
    aliasTargetFor(name, ICON_ALIASES.length, new Set())
  );
}
