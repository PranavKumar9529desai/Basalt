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

/** Reach evidence mined from a trace after the run, per mirror snapshot. */
export interface TraceReach {
  states: number;
  mirrorStates: number;
  maxProbes: number;
  sawNote: boolean;
  maxLines: number;
  loadedNote: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Parse trace.jsonl mirror snapshots. Bombadil's eventually reach laws do
 * not fail when the time limit cuts a trace short, so the runner re-checks
 * reach from the trace itself: a pass that never saw a note is vacuous.
 */
export function traceReach(traceJsonl: string): TraceReach {
  const reach: TraceReach = {
    states: 0,
    mirrorStates: 0,
    maxProbes: 0,
    sawNote: false,
    maxLines: 0,
    loadedNote: false,
  };
  for (const line of traceJsonl.split("\n")) {
    if (!line.trim()) continue;
    reach.states += 1;
    let row: unknown;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(row) || !Array.isArray(row.snapshots)) continue;
    for (const snapshot of row.snapshots) {
      if (!isRecord(snapshot) || snapshot.name !== "mirrorCell") continue;
      const mirror = snapshot.value;
      if (!isRecord(mirror)) continue;
      reach.mirrorStates += 1;
      if (typeof mirror.probes === "number") {
        reach.maxProbes = Math.max(reach.maxProbes, mirror.probes);
      }
      if (typeof mirror.notePath === "string" && mirror.notePath !== "") {
        reach.sawNote = true;
      }
      const linesValue = typeof mirror.lines === "number" ? mirror.lines : 0;
      if (linesValue > 0) {
        reach.maxLines = Math.max(reach.maxLines, linesValue);
        if (typeof mirror.notePath === "string" && mirror.notePath !== "") {
          reach.loadedNote = true;
        }
      }
    }
  }
  return reach;
}

export interface ReachGateResult {
  verdict: PbtVerdict;
  error: string | null;
}

/**
 * A Bombadil pass is only trusted when the trace proves the spec exercised
 * a loaded note editor. Bombadil's eventually() reach laws pass undecided
 * at time-limit truncation, so this gate is the actual vacuity check:
 * missing trace on a pass is infra; a mirror-bearing trace that never had
 * notePath and lines>0 in the same snapshot is a vacuous infra failure.
 * Specs without mirror snapshots keep their Bombadil verdict.
 */
export function applyReachGate(
  verdict: PbtVerdict,
  tracePresent: boolean,
  reach: TraceReach,
): ReachGateResult {
  if (verdict !== "pass") return { verdict, error: null };
  if (!tracePresent) {
    return { verdict: "infra", error: "pass without trace output" };
  }
  if (reach.mirrorStates > 0 && (!reach.loadedNote || reach.maxProbes === 0)) {
    return {
      verdict: "infra",
      error: "vacuous run: no loaded note editor was ever reached (see trace mirror snapshots)",
    };
  }
  return { verdict: "pass", error: null };
}

export interface RunOptions {
  spec: string;
  timeLimit: string;
  instance: string;
  attempts: number;
  shrink: boolean;
  fixture: boolean;
}

function flagValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

/**
 * `--name value` and `--name=value` forms. Unknown flags and invalid
 * instance ids throw: silently ignoring a typo like --fixtur must never
 * turn a fixture run into a copy-of-real-vault run (or vice versa).
 */
export function parseRunArgs(argv: readonly string[]): RunOptions {
  const allowed = new Set([
    "spec",
    "time-limit",
    "instance",
    "id",
    "attempts",
    "shrink",
    "fixture",
  ]);
  for (const entry of argv) {
    if (!entry.startsWith("--")) continue;
    const name = entry.slice(2).split("=")[0];
    if (!allowed.has(name)) throw new Error(`unknown option --${name}`);
  }
  const booleanFlag = (name: string): boolean =>
    argv.some(
      (entry) =>
        entry === `--${name}` ||
        (entry.startsWith(`--${name}=`) && entry.slice(name.length + 3) !== "false"),
    );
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
  const instance = valueOf("instance") ?? valueOf("id") ?? "pbt-run";
  if (!/^[a-z0-9][a-z0-9-]*$/.test(instance)) {
    throw new Error(
      `invalid --instance "${instance}": use lowercase letters, digits, and hyphens`,
    );
  }
  return {
    spec: valueOf("spec") ?? "scripts/pbt/specification.ts",
    timeLimit: valueOf("time-limit") ?? "60s",
    instance,
    attempts,
    shrink: booleanFlag("shrink"),
    fixture: booleanFlag("fixture"),
  };
}