import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  findDuplicateIconAliases,
  resolveIconName,
} from "@workspace/ui/components/icons";

interface CommandEntry {
  id: string;
  icon?: string;
}

export interface CommandIconCoverage {
  resolves: (name: string) => boolean;
  duplicateAliases: readonly string[];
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

if (import.meta.main) {
  const manifestPath = fileURLToPath(
    new URL("../../packages/commands/src/commands.json", import.meta.url),
  );
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CommandEntry[];
  const problems = commandIconProblems(manifest, {
    resolves: (name) => Boolean(resolveIconName(name)),
    duplicateAliases: findDuplicateIconAliases(),
  });
  if (problems.length > 0) {
    console.error(
      `Command icon check failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`,
    );
    process.exit(1);
  }
}
