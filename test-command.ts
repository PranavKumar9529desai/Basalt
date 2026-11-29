#!/usr/bin/env bun
/**
 * Root test command — the single verification seam for agents, CI and hooks.
 *
 * Forms (see the root package manifest for the named scripts):
 *
 *   bun run test:bounded -- <test-file>...   run exactly the named test files
 *   bun run test:affected                    select changed tests (pre-push stdin)
 *   bun run test:project -- <area>           run one named project selector
 *   bun run test:full                        every registered project (guarded)
 *
 * The full form is refused outside CI unless `--opt-in` (or
 * BASALT_FULL_SUITE_OPT_IN=1) is present; the refusal names the bounded form.
 * Every run is fail-fast, writes its output to `<log-dir>/latest.log` and its
 * machine-readable per-project duration summary to `<log-dir>/durations.json`.
 * The default log dir is `.basalt/test-command/` (gitignored, stable across
 * runs). `--log-dir`, `--runner` and `--timeout-ms` are injection seams used by
 * the command's own tests; they do not change the production path.
 *
 * Changed-file selection is the pre-push hook's algorithm, kept in one place:
 * this function is the selector the hook calls instead of embedding a second
 * one. Vitest project configuration stays an internal detail of this seam.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("./", import.meta.url));

/** Stable diagnostic identifiers. Tests and the contract check assert these. */
export const DIAGNOSTICS = {
  FULL_SUITE_REFUSED: "FULL_SUITE_REFUSED",
  NO_TEST_FILES: "NO_TEST_FILES",
  UNKNOWN_FORM: "UNKNOWN_FORM",
  UNKNOWN_PROJECT: "UNKNOWN_PROJECT",
  RUN_TIMED_OUT: "RUN_TIMED_OUT",
  RUN_FAILED: "RUN_FAILED",
  RUN_OK: "RUN_OK",
} as const;

export const BOUNDED_COMMAND = "bun run test:bounded";
export const FULL_OPT_IN = "--opt-in";
export const FULL_OPT_IN_ENV = "BASALT_FULL_SUITE_OPT_IN";

export const DEFAULT_LOG_DIR = join(ROOT, ".basalt", "test-command");
export const LOG_FILE = "latest.log";
export const SUMMARY_FILE = "durations.json";
export const RAW_RESULTS_FILE = "vitest-results.json";
export const DEFAULT_BOUNDED_TIMEOUT_MS = 120_000;
export const DEFAULT_FULL_TIMEOUT_MS = 900_000;

/** One named selector per registered area; later tickets add area commands here. */
export interface ProjectSelector {
  readonly key: string;
  readonly project: string;
  readonly paths: readonly string[];
}

export const PROJECT_SELECTORS: readonly ProjectSelector[] = [
  { key: "desktop", project: "desktop", paths: ["apps/desktop"] },
  { key: "benchmarks", project: "@workspace/benchmarks", paths: ["packages/benchmarks"] },
  { key: "commands", project: "@workspace/commands", paths: ["packages/commands"] },
  { key: "editor", project: "@workspace/editor", paths: ["packages/editor"] },
  { key: "graph", project: "@workspace/graph", paths: ["packages/graph"] },
  { key: "ui", project: "@workspace/ui", paths: ["packages/ui"] },
  { key: "keybindings", project: "@workspace/keybindings", paths: ["packages/keybindings"] },
  { key: "platform", project: "@workspace/platform", paths: ["packages/platform"] },
  { key: "views", project: "@workspace/views", paths: ["packages/views"] },
  { key: "utils", project: "@workspace/utils", paths: ["packages/utils"] },
  { key: "lint-rules", project: "@workspace/lint-rules", paths: ["oxlint-plugins"] },
  { key: "agent-tools", project: "@workspace/agent-tools", paths: ["scripts/agent"] },
  { key: "bench-tools", project: "@workspace/bench-tools", paths: ["scripts/bench"] },
  { key: "check-tools", project: "@workspace/check-tools", paths: ["scripts/checks"] },
];

export const TEST_FILE_PATTERN = /\.(?:test|spec)\.(?:ts|tsx|mjs)$/;

export type GitQuery = (args: string[]) => string;

const defaultGit: GitQuery = (args) =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });

/**
 * The pre-push selector, verbatim in behaviour: one line per pushed ref is
 * `<local ref> <local sha> <remote ref> <remote sha>`; a new branch selects its
 * whole tree, otherwise only added/copied/modified/renamed files. Test files
 * are deduplicated and sorted. Callers may inject `git` for fixtures.
 */
export function selectAffectedTestFiles(
  pushInput: string,
  git: GitQuery = defaultGit,
): string[] {
  const tests = new Set<string>();
  for (const line of pushInput.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 4) continue;
    const localSha = fields[1];
    const remoteSha = fields[3];
    if (!localSha) continue;
    const files = /^0+$/.test(remoteSha)
      ? git(["ls-tree", "-r", "--name-only", localSha])
      : git(["diff", "--name-only", "--diff-filter=ACMR", remoteSha, localSha]);
    for (const file of files.split("\n")) {
      if (TEST_FILE_PATTERN.test(file)) tests.add(file);
    }
  }
  return [...tests].sort();
}

/** CI or the single named opt-in admits the full form; nothing else does. */
export function fullSuitePermitted(
  env: NodeJS.ProcessEnv,
  optIn: boolean,
): boolean {
  return Boolean(env.CI) || optIn;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface JsonTestResult {
  readonly name?: string;
  readonly startTime?: number;
  readonly endTime?: number;
  readonly assertionResults?: readonly unknown[];
}

export interface DurationEntry {
  readonly name: string;
  readonly durationMs: number;
  readonly tests: number;
}

export interface DurationSummary {
  readonly schema: 1;
  readonly form: string;
  readonly projects: readonly DurationEntry[];
}

/** Attribute a test file to the named project selector that owns its path. */
export function projectForFile(file: string): string {
  const normalized = file.replace(/\\/g, "/");
  const rootPrefix = ROOT.replace(/\\/g, "/");
  const relative = normalized.startsWith(rootPrefix)
    ? normalized.slice(rootPrefix.length)
    : normalized;
  const selector = PROJECT_SELECTORS.find((entry) =>
    entry.paths.some((prefix) => relative.startsWith(`${prefix}/`)),
  );
  return selector?.project ?? "@workspace/root";
}

/** Shape-only summary: durations are diagnostic data, never a gate or assertion. */
export function buildDurationSummary(
  form: string,
  results: readonly JsonTestResult[],
): DurationSummary {
  const byProject = new Map<string, { durationMs: number; tests: number }>();
  for (const result of results) {
    const name = projectForFile(result.name ?? "");
    const entry = byProject.get(name) ?? { durationMs: 0, tests: 0 };
    entry.durationMs += Math.max(
      0,
      (result.endTime ?? 0) - (result.startTime ?? 0),
    );
    entry.tests += result.assertionResults?.length ?? 0;
    byProject.set(name, entry);
  }
  return {
    schema: 1,
    form,
    projects: [...byProject.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, entry]) => ({ name, ...entry })),
  };
}

export interface InvocationOptions {
  readonly form: "bounded" | "full" | "project";
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  readonly logDir: string;
  readonly runner?: string;
}

export interface InvocationResult {
  readonly status: number;
  readonly diagnostic: string;
  readonly logPath: string;
  readonly summaryPath: string;
}

/** Spawn one fail-fast run, then persist its log and duration summary. */
export function invoke(options: InvocationOptions): InvocationResult {
  const jsonPath = join(options.logDir, RAW_RESULTS_FILE);
  mkdirSync(options.logDir, { recursive: true });
  if (existsSync(jsonPath)) rmSync(jsonPath);

  const reporterFlags = [
    "--reporter=default",
    "--reporter=json",
    `--outputFile.json=${jsonPath}`,
  ];
  const command = options.runner ?? "bash";
  const args = options.runner
    ? [...options.args]
    : [
        join(ROOT, "scripts", "with-limits.sh"),
        "light",
        "bunx",
        "vitest",
        "run",
        ...options.args,
        ...reporterFlags,
      ];

  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: { ...options.env, BASALT_TEST_JSON_OUT: jsonPath },
    encoding: "utf8",
    timeout: options.timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });

  const timedOut =
    result.error?.code === "ETIMEDOUT" || result.signal === "SIGTERM";
  const diagnostic = timedOut
    ? DIAGNOSTICS.RUN_TIMED_OUT
    : result.status === 0
      ? DIAGNOSTICS.RUN_OK
      : DIAGNOSTICS.RUN_FAILED;
  const status = diagnostic === DIAGNOSTICS.RUN_OK ? 0 : 1;

  let results: JsonTestResult[] = [];
  if (existsSync(jsonPath)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(jsonPath, "utf8"));
      if (isRecord(parsed) && Array.isArray(parsed.testResults)) {
        results = parsed.testResults as JsonTestResult[];
      }
    } catch {
      // A malformed runner report is a diagnostic, not an exception: the
      // summary is still emitted with the projects that did report.
    }
  }

  const logPath = join(options.logDir, LOG_FILE);
  const summaryPath = join(options.logDir, SUMMARY_FILE);
  const output = [
    result.stdout ?? "",
    result.stderr ?? "",
    `[test-command] ${diagnostic} log=${logPath}`,
  ].join("\n");
  writeFileSync(logPath, output);
  writeFileSync(
    summaryPath,
    `${JSON.stringify(buildDurationSummary(options.form, results), null, 2)}\n`,
  );

  return { status, diagnostic, logPath, summaryPath };
}

interface ParsedFlags {
  readonly optIn: boolean;
  readonly logDir?: string;
  readonly runner?: string;
  readonly timeoutMs?: number;
  readonly positional: string[];
}

function parseFlags(rest: readonly string[]): ParsedFlags {
  const positional: string[] = [];
  let optIn = false;
  let logDir: string | undefined;
  let runner: string | undefined;
  let timeoutMs: number | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? "";
    if (arg === FULL_OPT_IN || arg === "--serial") {
      optIn = true;
    } else if (arg === "--log-dir") {
      logDir = rest[(index += 1)];
    } else if (arg.startsWith("--log-dir=")) {
      logDir = arg.slice("--log-dir=".length);
    } else if (arg === "--runner") {
      runner = rest[(index += 1)];
    } else if (arg === "--timeout-ms") {
      timeoutMs = Number(rest[(index += 1)]);
    } else if (arg.startsWith("--timeout-ms=")) {
      timeoutMs = Number(arg.slice("--timeout-ms=".length));
    } else if (arg.startsWith("--")) {
      positional.push(arg);
    } else {
      positional.push(arg);
    }
  }
  return { optIn, logDir, runner, timeoutMs, positional };
}

export function main(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): number {
  const form = argv[0];
  const flags = parseFlags(argv.slice(1));
  const fail = (diagnostic: string, detail: string): number => {
    process.stderr.write(`[test-command] ${diagnostic} ${detail}\n`);
    return 2;
  };

  if (form !== "bounded" && form !== "affected" && form !== "full" && form !== "project") {
    return fail(
      DIAGNOSTICS.UNKNOWN_FORM,
      `unknown form '${form ?? ""}'; use bounded, affected, project or full`,
    );
  }

  if (form === "full" && !fullSuitePermitted(env, flags.optIn || env[FULL_OPT_IN_ENV] === "1")) {
    return fail(
      DIAGNOSTICS.FULL_SUITE_REFUSED,
      `the full suite is CI-owned; use ${BOUNDED_COMMAND} for agent verification or pass ${FULL_OPT_IN} for the one serial run`,
    );
  }

  let runForm: "bounded" | "full" | "project";
  let args: string[];
  if (form === "affected") {
    args = selectAffectedTestFiles(readFileSync(0, "utf8"));
    runForm = "bounded";
  } else if (form === "project") {
    const selector = PROJECT_SELECTORS.find((entry) => entry.key === flags.positional[0]);
    if (!selector) {
      return fail(
        DIAGNOSTICS.UNKNOWN_PROJECT,
        `unknown project '${flags.positional[0] ?? ""}'; known areas: ${PROJECT_SELECTORS.map((entry) => entry.key).join(", ")}`,
      );
    }
    args = [`--project=${selector.project}`];
    runForm = "project";
  } else {
    args = [...flags.positional];
    runForm = form;
  }

  if (runForm === "bounded" && args.length === 0) {
    process.stderr.write(
      `[test-command] ${DIAGNOSTICS.NO_TEST_FILES} no test files selected; nothing to run\n`,
    );
    return 0;
  }

  const envTimeout = Number(env.BASALT_TEST_TIMEOUT_MS ?? 0);
  const timeoutMs =
    flags.timeoutMs ??
    (envTimeout > 0
      ? envTimeout
      : form === "full"
        ? DEFAULT_FULL_TIMEOUT_MS
        : DEFAULT_BOUNDED_TIMEOUT_MS);
  const logDir =
    flags.logDir ?? env.BASALT_TEST_LOG_DIR ?? DEFAULT_LOG_DIR;
  const runner = flags.runner ?? env.BASALT_TEST_RUNNER;

  const result = invoke({
    form: runForm,
    args,
    env,
    timeoutMs,
    logDir,
    runner,
  });
  process.stdout.write(
    `[test-command] ${result.diagnostic} summary=${result.summaryPath} log=${result.logPath}\n`,
  );
  return result.status;
}

if (import.meta.main) process.exit(main());
