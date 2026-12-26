import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface ManifestEntry {
  id: string;
}

export function manifestCommandIds(
  manifest: readonly ManifestEntry[],
): string[] {
  const counts = new Map<string, number>();
  for (const entry of manifest) {
    counts.set(entry.id, (counts.get(entry.id) ?? 0) + 1);
  }
  const duplicates = [...counts.entries()].filter(([, count]) => count > 1);
  if (duplicates.length > 0) {
    throw new Error(
      `Duplicate command id(s) in manifest: ${duplicates
        .map(([id, count]) => `${JSON.stringify(id)} (${count}x)`)
        .join(", ")}.`,
    );
  }
  return [...counts.keys()];
}

export function renderCommandIdsFile(ids: readonly string[]): string {
  const entries = ids.map((id) => `  ${JSON.stringify(id)},`).join("\n");
  return `/**
 * GENERATED FILE — do not edit.
 *
 * Source of truth: \`packages/commands/src/commands.json\`.
 * Regenerate: \`bun scripts/checks/gen-command-ids.ts\`
 * Verify in CI: \`bun run check:command-ids\`
 */

export const COMMAND_IDS = [
${entries}
] as const;

export type CommandId = (typeof COMMAND_IDS)[number];

export function isCommandId(value: string): value is CommandId {
  return (COMMAND_IDS as readonly string[]).includes(value);
}
`;
}

const manifestPath = fileURLToPath(
  new URL("../../packages/commands/src/commands.json", import.meta.url),
);
const outputPath = fileURLToPath(
  new URL("../../packages/commands/src/command-ids.generated.ts", import.meta.url),
);

if (import.meta.main) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestEntry[];
  try {
    const ids = manifestCommandIds(manifest);
    writeFileSync(outputPath, renderCommandIdsFile(ids));
  } catch (error) {
    console.error(
      `gen-command-ids: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
