import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

interface ManifestEntry {
  id: string;
}

const manifestPath = fileURLToPath(
  new URL("../../packages/commands/src/commands.json", import.meta.url),
);
const outputPath = fileURLToPath(
  new URL("../../packages/commands/src/command-ids.generated.ts", import.meta.url),
);

const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestEntry[];
const ids = [...new Set(manifest.map((entry) => entry.id))];
const entries = ids.map((id) => `  ${JSON.stringify(id)},`).join("\n");

const content = `/**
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

writeFileSync(outputPath, content);
