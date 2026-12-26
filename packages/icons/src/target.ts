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
  type TabNumberIconName,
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

/**
 * Immutable name-to-geometry table. Built once from the static glyph/custom
 * registries and frozen; one name resolves to one target for DOM and
 * semantic-name validation.
 */
function buildIconTargets(): Readonly<Record<string, IconGeometry>> {
  const geometryTargets = new Map<string, IconGeometry>();
  for (const [name, parts] of Object.entries(GLYPHS)) {
    geometryTargets.set(name, makeTarget(name, parts as readonly IconPart[]));
  }

  const customTargets = new Map<string, IconGeometry>();
  for (const [name, parts] of Object.entries(STATIC_CUSTOM_ICONS)) {
    customTargets.set(name, makeTarget(name, parts as readonly IconPart[]));
  }
  for (let number = 1; number <= 9; number += 1) {
    const name = `tab-${number}` as TabNumberIconName;
    customTargets.set(
      name,
      makeTarget(name, (customIconParts(name) ?? []) as readonly IconPart[]),
    );
  }

  const targets = new Map<string, IconGeometry>();
  for (const [name, target] of customTargets) targets.set(name, target);
  for (const [alias, mappedName] of Object.entries(CUSTOM_ICON_ALIASES)) {
    const target =
      geometryTargets.get(mappedName) ?? customTargets.get(mappedName);
    if (target && !targets.has(alias)) targets.set(alias, target);
  }
  for (const [semanticName, glyphName] of Object.entries(COMMAND_ICON_GLYPHS)) {
    if (targets.has(semanticName)) continue;
    const target =
      geometryTargets.get(glyphName) ?? customTargets.get(glyphName);
    if (target) targets.set(semanticName, target);
  }
  for (const [name, target] of geometryTargets) {
    if (!targets.has(name)) targets.set(name, target);
  }
  for (const [alias, targetName] of ICON_ALIASES) {
    if (targets.has(alias)) continue;
    const target =
      targets.get(targetName) ??
      geometryTargets.get(targetName) ??
      customTargets.get(targetName);
    if (target) targets.set(alias, target);
  }
  return Object.freeze(Object.fromEntries(targets));
}

const TARGETS: Readonly<Record<string, IconGeometry>> = Object.freeze(
  buildIconTargets(),
);

/** Resolves any accepted icon name to its canonical geometry. */
export function resolveIconTarget(
  name: string | undefined,
): IconGeometry | undefined {
  if (!name || !Object.hasOwn(TARGETS, name)) return undefined;
  return TARGETS[name];
}
