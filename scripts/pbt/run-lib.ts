import { createHash } from "node:crypto";

/** One deterministic fixture-vault file, vault-relative path plus exact bytes. */
export interface FixtureFile {
  path: string;
  content: string;
}

/**
 * The fixture vault every run starts from. Bytes are fixed in code so a run's
 * only inputs are this list and the spec; the hash recorded in the summary
 * pins exactly what the app indexed.
 */
export function fixtureFiles(): FixtureFile[] {
  const longLines: string[] = ["# Long note", ""];
  for (let i = 1; i <= 40; i += 1) {
    longLines.push(
      `## Section ${i}`,
      "",
      `Paragraph bale ${i} with enough plain words to wrap lines in the editor view and [[alpha]] mentions.`,
      "",
    );
  }
  longLines.push(
    "```ts",
    "const answer = 42;",
    "```",
    "",
    `Tail line with a very long unstructured line ${"a".repeat(150)} end.`,
  );
  return [
    {
      path: "alpha.md",
      content:
        "# Alpha note\n\nA note about apples and dvanced topics. Links back to [[todo-list]].\n\n- [ ] revise alpha summary\n- plain bullet\n\n==highlighted== plain text and a [[long-note]] link.\n",
    },
    {
      path: "todo-list.md",
      content:
        "---\ntags: [pbt, fixture]\npriority: high\n---\n# Todo list\n\n- [ ] first task from [[alpha]]\n- [x] done task\n- [ ] task with ==highlight==\n\nSome prose about bananas and cabbages.\n",
    },
    { path: "long-note.md", content: `${longLines.join("\n")}\n` },
  ];
}

/** sha256 over sorted `path\0content\0` entries; changes iff any byte changes. */
export function fixtureHash(files: readonly FixtureFile[]): string {
  const hash = createHash("sha256");
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of sorted) {
    hash.update(file.path);
    hash.update("\0");
    hash.update(file.content);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export type PbtVerdict = "pass" | "violation" | "infra";

/** Bombadil exits 0 on a clean time-limit finish and 2 on a violation. */
export function verdictForExit(code: number | null): PbtVerdict {
  if (code === 0) return "pass";
  if (code === 2) return "violation";
  return "infra";
}

export function exitCodeForVerdict(verdict: PbtVerdict): number {
  if (verdict === "pass") return 0;
  if (verdict === "violation") return 2;
  return 1;
}

/** Property names from Bombadil's `<name> was violated:` log lines, unique. */
export function parseViolatedProperties(log: string): string[] {
  const names = new Set<string>();
  for (const match of log.matchAll(/^([A-Za-z0-9_]+) was violated:/gm)) {
    names.add(match[1]);
  }
  return [...names];
}

/** Bombadil logs one timestamped line per applied action; actions ≈ states. */
export function countActions(log: string): number {
  return log.match(/^\d{2}:\d{2}\.\d{3} /gm)?.length ?? 0;
}

export interface RunOptions {
  spec: string;
  timeLimit: string;
  instance: string;
  attempts: number;
  shrink: boolean;
}

function flagValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

/** `--name value` and `--name=value` forms; unknown flags are ignored. */
export function parseRunArgs(argv: readonly string[]): RunOptions {
  const valueOf = (name: string): string | undefined => {
    const eq = argv.find((entry) => entry.startsWith(`--${name}=`));
    if (eq) return eq.slice(name.length + 3);
    return flagValue(argv, name);
  };
  const rawAttempts = Number(valueOf("attempts") ?? "3");
  const attempts =
    Number.isInteger(rawAttempts) && rawAttempts >= 1 && rawAttempts <= 5
      ? rawAttempts
      : 3;
  return {
    spec: valueOf("spec") ?? "scripts/pbt/specification.ts",
    timeLimit: valueOf("time-limit") ?? "60s",
    instance: valueOf("instance") ?? valueOf("id") ?? "pbt-run",
    attempts,
    shrink: argv.includes("--shrink"),
  };
}