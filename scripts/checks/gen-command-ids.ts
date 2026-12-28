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

/** Return a drift message when the on-disk file differs from rendered output. */
export function commandIdsDrift(
  existing: string | null,
  expected: string,
): string | null {
  if (existing === null) return "generated command id module is missing";
  if (existing !== expected) return "generated command id module is out of date";
  return null;
}

const manifestPath = fileURLToPath(
  new URL("../../packages/commands/src/commands.json", import.meta.url),
);
const outputPath = fileURLToPath(
  new URL("../../packages/commands/src/command-ids.generated.ts", import.meta.url),
);

if (import.meta.main) {
  const checkOnly = process.argv.includes("--check");
  const unknown = process.argv.slice(2).filter((arg) => arg !== "--check");
  if (unknown.length > 0) {
    console.error(`gen-command-ids: unknown argument(s): ${unknown.join(" ")}`);
    process.exit(2);
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestEntry[];
    const rendered = renderCommandIdsFile(manifestCommandIds(manifest));
    if (checkOnly) {
      let existing: string | null = null;
      try {
        existing = readFileSync(outputPath, "utf8");
      } catch {
        existing = null;
      }
      const drift = commandIdsDrift(existing, rendered);
      if (drift) {
        console.error(
          `gen-command-ids: ${drift}; run \`bun scripts/checks/gen-command-ids.ts\` to regenerate`,
        );
        process.exit(1);
      }
      console.log("gen-command-ids: OK (generated command ids are current)");
    } else {
      writeFileSync(outputPath, rendered);
    }
  } catch (error) {
    console.error(
      `gen-command-ids: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
