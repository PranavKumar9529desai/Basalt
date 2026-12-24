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

/**
 * Precomputed name-to-geometry table. One name resolves to one target; the
 * same table serves React, DOM and semantic-name validation.
 */
const TARGETS = new Map<string, IconGeometry>();

for (const [name, target] of customTargets) {
  TARGETS.set(name, target);
}
for (const [alias, mappedName] of Object.entries(CUSTOM_ICON_ALIASES)) {
  const target =
    geometryTargets.get(mappedName) ?? customTargets.get(mappedName);
  if (target && !TARGETS.has(alias)) TARGETS.set(alias, target);
}
for (const [semanticName, glyphName] of Object.entries(COMMAND_ICON_GLYPHS)) {
  if (TARGETS.has(semanticName)) continue;
  const target =
    geometryTargets.get(glyphName) ?? customTargets.get(glyphName);
  if (target) TARGETS.set(semanticName, target);
}
for (const [name, target] of geometryTargets) {
  if (!TARGETS.has(name)) TARGETS.set(name, target);
}
for (const [alias, targetName] of ICON_ALIASES) {
  if (TARGETS.has(alias)) continue;
  const target =
    TARGETS.get(targetName) ??
    geometryTargets.get(targetName) ??
    customTargets.get(targetName);
  if (target) TARGETS.set(alias, target);
}

/** Resolves any accepted icon name to its canonical geometry. */
export function resolveIconTarget(
  name: string | undefined,
): IconGeometry | undefined {
  return name ? TARGETS.get(name) : undefined;
}
