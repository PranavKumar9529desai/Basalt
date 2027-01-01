import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  COMMAND_GLYPHS,
  COMMAND_ICON_GLYPHS,
  CUSTOM_ICON_ALIASES,
  GLYPHS,
  ICON_ALIASES,
  LUCIDE_ONLY_GLYPHS,
  OBSIDIAN_GLYPHS,
  STATIC_CUSTOM_ICONS,
  TABLER_GLYPHS,
  findDuplicateIconAliases,
  resolveIconName,
} from "@workspace/icons";

interface CommandEntry {
  id: string;
  icon?: string;
}

export interface CommandIconCoverage {
  resolves: (name: string) => boolean;
  duplicateAliases: readonly string[];
}

export interface IconRegistrySnapshot {
  geometry: readonly (readonly [string, Readonly<Record<string, unknown>>])[];
  semantic: readonly (readonly [string, Readonly<Record<string, unknown>>])[];
  commandTargets: Readonly<Record<string, string>>;
  aliases: readonly (readonly [string, string])[];
  resolves: (name: string) => boolean;
}

export function commandIconProblems(
  manifest: readonly CommandEntry[],
  coverage: CommandIconCoverage,
): string[] {
  const problems: string[] = [];
  for (const alias of coverage.duplicateAliases) {
    problems.push(`Duplicate icon alias "${alias}" maps to more than one target.`);
  }
  for (const command of manifest) {
    if (!command.icon || coverage.resolves(command.icon)) continue;
    problems.push(
      `Command "${command.id}" names unresolved icon "${command.icon}".`,
    );
  }
  return problems;
}

export function iconRegistryProblems(snapshot: IconRegistrySnapshot): string[] {
  const problems: string[] = [];
  const geometryOwner = new Map<string, string>();
  for (const [label, table] of snapshot.geometry) {
    for (const name of Object.keys(table)) {
      const previous = geometryOwner.get(name);
      if (previous) {
        problems.push(
          `Glyph "${name}" is defined in both ${previous} and ${label}.`,
        );
      } else {
        geometryOwner.set(name, label);
      }
    }
  }

  const semanticOwner = new Map<string, string>();
  for (const [label, table] of snapshot.semantic) {
    for (const name of Object.keys(table)) {
      const previous = semanticOwner.get(name);
      if (previous) {
        problems.push(
          `Semantic icon "${name}" is owned by both ${previous} and ${label}.`,
        );
      } else {
        semanticOwner.set(name, label);
      }
      const geometryLabel = geometryOwner.get(name);
      if (!geometryLabel) continue;
      const sameCommandTarget =
        label === "COMMAND_ICON_GLYPHS" &&
        snapshot.commandTargets[name] === name &&
        geometryLabel !== "STATIC_CUSTOM_ICONS";
      if (!sameCommandTarget) {
        problems.push(
          `Semantic icon "${name}" shadows glyph geometry in ${geometryLabel}.`,
        );
      }
    }
  }

  for (const [alias, target] of snapshot.aliases) {
    if (!snapshot.resolves(target)) {
      problems.push(`Icon alias "${alias}" targets unresolved icon "${target}".`);
    }
  }
  return [...new Set(problems)];
}

if (import.meta.main) {
  const manifestPath = fileURLToPath(
    new URL("../../packages/commands/src/commands.json", import.meta.url),
  );
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CommandEntry[];
  const problems = [
    ...commandIconProblems(manifest, {
      resolves: (name) => Boolean(resolveIconName(name)),
      duplicateAliases: findDuplicateIconAliases(),
    }),
    ...iconRegistryProblems({
      geometry: [
        ["TABLER_GLYPHS", TABLER_GLYPHS],
        ["LUCIDE_ONLY_GLYPHS", LUCIDE_ONLY_GLYPHS],
        ["COMMAND_GLYPHS", COMMAND_GLYPHS],
        ["OBSIDIAN_GLYPHS", OBSIDIAN_GLYPHS],
        ["STATIC_CUSTOM_ICONS", STATIC_CUSTOM_ICONS],
      ],
      semantic: [
        ["COMMAND_ICON_GLYPHS", COMMAND_ICON_GLYPHS],
        ["CUSTOM_ICON_ALIASES", CUSTOM_ICON_ALIASES],
      ],
      commandTargets: COMMAND_ICON_GLYPHS,
      aliases: ICON_ALIASES,
      resolves: (name) => Boolean(resolveIconName(name)),
    }),
  ];
  const registeredNames = Object.keys(GLYPHS);
  if (registeredNames.length === 0) problems.push("Glyph registry is empty.");
  if (problems.length > 0) {
    console.error(
      `Command icon check failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`,
    );
    process.exit(1);
  }
}
