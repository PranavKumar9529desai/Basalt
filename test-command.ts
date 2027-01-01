#!/usr/bin/env bun
/**
 * Root test command — the single verification seam for agents, CI and hooks.
 *
 * Forms (see the root package manifest for the named scripts):
 *
 *   bun run test:bounded -- <test-file>...   run exactly the named test files
 *   bun run test:affected                    select impacted suites (pre-push stdin)
 *   bun run test:project -- <area>           run one named project selector
 *   bun run test:full                        every registered project (guarded)
 *
 * The full form is refused outside CI unless `--opt-in` (or
 * BASALT_FULL_SUITE_OPT_IN=1) is present; the refusal names the bounded form.
 * Every run is fail-fast, writes its output to `<log-dir>/latest.log` and its
 * machine-readable per-project duration summary to `<log-dir>/durations.json`.
 * Affected runs also record a `selection` section in that summary: the
 * changed-path count, selected suite counts per ecosystem, and every
 * selection diagnostic that fired.
 * The default log dir is `.basalt/test-command/` (gitignored, stable across
 * runs). `--log-dir`, `--runner` and `--timeout-ms` are injection seams used by
 * the command's own tests; they do not change the production path.
 *
 * Changed-file selection is the pre-push hook's algorithm, kept in one place:
 * this function is the selector the hook calls instead of embedding a second
 * one. Vitest project configuration stays an internal detail of this seam.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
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
  NO_IMPACTED_SUITES: "NO_IMPACTED_SUITES",
  EMPTY_STDIN: "EMPTY_STDIN",
  RUST_DEFERRED: "RUST_DEFERRED",
  UNMAPPED_SOURCE_FILE: "UNMAPPED_SOURCE_FILE",
  SELECTION_FAILED: "SELECTION_FAILED",
} as const;

export const BOUNDED_COMMAND = "bun run test:bounded";
export const INTEGRATION_REF = "main";
export const FULL_OPT_IN = "--opt-in";
export const FULL_OPT_IN_ENV = "BASALT_FULL_SUITE_OPT_IN";
export const DEFER_RUST_FLAG = "--defer-rust";
export const DEFER_RUST_ENV = "BASALT_DEFER_RUST";

export const DEFAULT_LOG_DIR = join(ROOT, ".basalt", "test-command");
export const LOG_FILE = "latest.log";
export const SUMMARY_FILE = "durations.json";
export const RAW_RESULTS_FILE = "vitest-results.json";
export const DEFAULT_BOUNDED_TIMEOUT_MS = 120_000;
export const DEFAULT_FULL_TIMEOUT_MS = 900_000;
export const TIMEOUT_MS_PER_SELECTED_SUITE = 3_000;

export interface TimeoutResolution {
  readonly form: string;
  readonly selectedCount?: number;
  readonly flagTimeoutMs?: number;
  readonly envTimeoutMs?: number;
}

/**
 * Resolve the run budget. An explicit `--timeout-ms` flag or
 * `BASALT_TEST_TIMEOUT_MS` value wins; otherwise a large bounded selection
 * scales by suite count, so a wide affected range is not cut off by the
 * small-selection budget. Selections whose scaled budget is below the
 * default keep that default unchanged.
 */
export function resolveTimeoutMs(options: TimeoutResolution): number {
  if (options.flagTimeoutMs !== undefined) return options.flagTimeoutMs;
  if (options.envTimeoutMs !== undefined && options.envTimeoutMs > 0) {
    return options.envTimeoutMs;
  }
  const defaultMs =
    options.form === "full"
      ? DEFAULT_FULL_TIMEOUT_MS
      : DEFAULT_BOUNDED_TIMEOUT_MS;
  const scaledMs = (options.selectedCount ?? 0) * TIMEOUT_MS_PER_SELECTED_SUITE;
  return Math.max(defaultMs, scaledMs);
}

/** One named selector per registered area; later tickets add area commands here. */
export interface ProjectSelector {
  readonly key: string;
  readonly project: string;
  readonly paths: readonly string[];
}

export const PROJECT_SELECTORS: readonly ProjectSelector[] = [
  { key: "desktop", project: "desktop", paths: ["apps/desktop"] },
  { key: "app-api", project: "@workspace/app-api", paths: ["packages/app-api"] },
  { key: "benchmarks", project: "@workspace/benchmarks", paths: ["packages/benchmarks"] },
  { key: "commands", project: "@workspace/commands", paths: ["packages/commands"] },
  { key: "editor", project: "@workspace/editor", paths: ["packages/editor"] },
  { key: "graph", project: "@workspace/graph", paths: ["packages/graph"] },
  { key: "ui", project: "@workspace/ui", paths: ["packages/ui"] },
  { key: "keybindings", project: "@workspace/keybindings", paths: ["packages/keybindings"] },
  { key: "platform", project: "@workspace/platform", paths: ["packages/platform"] },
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

export interface RustCrate {
  readonly name: string;
  readonly dir: string;
  readonly dependencies?: readonly string[];
}

export interface ImpactInputs {
  readonly testFiles?: readonly string[];
  /** Executable entry files (e.g. shebang CLIs) whose import graph is
   * noted, never fatal by itself: modules reached only through them are
   * non-fatal. Pattern entrypoints (main, preload, routes, workers) are
   * recognised without this list. */
  readonly entryFiles?: readonly string[];
  readonly importsOf?: Readonly<Record<string, readonly string[]>>;
  /** Fixture/corpus paths or directories each suite's content references. */
  readonly referencesOf?: Readonly<Record<string, readonly string[]>>;
  readonly crates?: readonly RustCrate[];
  readonly deletedFiles?: readonly string[];
}

export interface ChangedImpact {
  readonly changedFile: string;
  readonly suites: readonly string[];
}

export interface RustImpact {
  readonly changedFile: string;
  readonly crates: readonly string[];
}

export interface ImpactSelection {
  readonly selected: readonly string[];
  readonly rustCrates: readonly string[];
  readonly unmappedSourceFiles: readonly string[];
  /** Declarations, generated files and entrypoints reaching no suite: noted, never fatal. */
  readonly nonFatalSourceFiles: readonly string[];
  readonly impacts: readonly ChangedImpact[];
  readonly rustImpacts: readonly RustImpact[];
}

export interface AffectedSelection extends ImpactSelection {
  readonly changedFiles: readonly string[];
  readonly deletedFiles: readonly string[];
}

export interface AffectedOptions {
  readonly integrationRef?: string;
}

const SOURCE_FILE_PATTERN = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const CONFIG_FILE_PATTERN = /(^|\/)[^/]*\.config\.[^/]+$/;
const RESOLVE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
] as const;
const SPECIFIER_PATTERN = /\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;

function normalizeRepoPath(file: string): string {
  const parts: string[] = [];
  for (const part of file.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function isRustFile(file: string): boolean {
  return (
    file.endsWith(".rs") || file === "Cargo.toml" || file.endsWith("/Cargo.toml")
  );
}

function isSourceFile(file: string): boolean {
  return (
    SOURCE_FILE_PATTERN.test(file) &&
    !TEST_FILE_PATTERN.test(file) &&
    !CONFIG_FILE_PATTERN.test(file)
  );
}

function dirOf(file: string): string {
  const index = file.lastIndexOf("/");
  return index < 0 ? "" : file.slice(0, index);
}

function stemOf(file: string): string {
  const base = file.slice(file.lastIndexOf("/") + 1);
  return base.replace(/\.(?:test|spec)\.[^.]+$/, "").replace(/\.[^.]+$/, "");
}

function baseOf(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

/** Worker-role entries are loaded by URL, never imported by a suite. */
function isWorkerEntryFile(file: string): boolean {
  const stem = baseOf(file).replace(/\.[^.]+$/, "");
  return /(?:^|[-_.])worker(?:[-_.]|$)/i.test(stem) || /worker$/i.test(stem);
}

/** Application and process entrypoints, reached by the runtime, not suites. */
function isEntrypointFile(file: string): boolean {
  const base = baseOf(file);
  if (isWorkerEntryFile(file)) return true;
  if (isTestSetupFile(file)) return true;
  // Scenario scripts are path-invoked entries (the agent runner loads one
  // by path at run time), never imported by a suite.
  if (/(^|\/)scenarios\/[^/]+$/.test(file)) return true;
  // Benchmark surfaces are path-invoked entries (the bench kernel loads
  // them by registration id at run time), never imported by a suite.
  if (/(^|\/)shared\/benchmarks\/[^/]+$/.test(file)) return true;
  if (/^main\.(?:ts|tsx|mts|js|jsx|mjs|cjs)$/.test(base)) return true;
  if (/(^|\/)src\/main\/index\.[^/]+$/.test(file)) return true;
  if (/(^|\/)src\/preload\/index\.[^/]+$/.test(file)) return true;
  if (/(^|\/)routes\/(?:index|__root)\.[^/]+$/.test(file)) return true;
  return false;
}

/** Declarations, generated outputs and application entrypoints reach no
 * suite by design; they are noted in the summary, never unmapped-fatal. */
function isNonFatalSourceFile(file: string): boolean {
  const base = baseOf(file);
  if (/\.d\.(?:ts|mts|cts)$/.test(base)) return true;
  if (/\.(?:gen|generated)\.[^/]+$/.test(base)) return true;
  if (/(^|\/)generated\//.test(file)) return true;
  return isEntrypointFile(file);
}

function isFixtureLike(file: string): boolean {
  return /(^|\/)((?:fixtures?|corpus))(?:\/|$)/.test(file);
}

function isTestSetupFile(file: string): boolean {
  return (
    /(^|\/)((?:test|tests|_helpers))(?:\/|$)/.test(file) &&
    /^setup(?:\.[^/]+)?\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(baseOf(file))
  );
}

/** Owning project prefix: apps/<app>, packages/<pkg>, scripts/<area>. */
function projectPrefixOf(file: string): string {
  const parts = file.split("/");
  if (parts.length > 2 && parts[0] && parts[1])
    return parts[0] + "/" + parts[1];
  return parts[0] ?? "";
}

interface TsImpactContext {
  readonly candidates: ReadonlySet<string>;
  readonly reachableByTest: ReadonlyMap<string, ReadonlySet<string>>;
  readonly referencesByTest: ReadonlyMap<string, readonly string[]>;
  readonly deleted: ReadonlySet<string>;
  /** Modules reachable only through entrypoint graphs: noted, never fatal. */
  readonly entryReachable: ReadonlySet<string>;
  /** Project prefixes that register at least one suite candidate. */
  readonly candidateProjects: ReadonlySet<string>;
  readonly entryFiles: ReadonlySet<string>;
}

/** TypeScript impact for one changed file: itself, colocated and import-
 * reaching suites, setup-file project suites, and fixture references. */
function tsSuitesForChangedFile(
  file: string,
  ctx: TsImpactContext,
): Set<string> {
  const suites = new Set<string>();
  if (TEST_FILE_PATTERN.test(file)) {
    suites.add(file);
    return suites;
  }
  if (isSourceFile(file)) {
    const stem = stemOf(file);
    for (const test of ctx.candidates) {
      if (dirOf(test) !== dirOf(file)) continue;
      const testStem = stemOf(test);
      if (testStem === stem || testStem.startsWith(stem + "."))
        suites.add(test);
    }
    for (const [test, reachable] of ctx.reachableByTest) {
      if (reachable.has(file)) suites.add(test);
    }
  }
  if (isTestSetupFile(file)) {
    const prefix = projectPrefixOf(file);
    if (prefix) {
      for (const test of ctx.candidates) {
        if (test === prefix || test.startsWith(prefix + "/")) suites.add(test);
      }
    }
  }
  if (isFixtureLike(file)) {
    for (const [test, refs] of ctx.referencesByTest) {
      if (ctx.deleted.has(test) || !ctx.candidates.has(test)) continue;
      for (const ref of refs) {
        const clean = ref.replace(/\/+$/, "");
        const isDirRef = !baseOf(clean).includes(".");
        if (clean === file || (isDirRef && file.startsWith(clean + "/"))) {
          suites.add(test);
          break;
        }
      }
    }
  }
  return suites;
}

/** Rust impact for one changed file, or undefined when not Rust-owned. */
function rustCratesForChangedFile(
  file: string,
  crates: readonly { name: string; dir: string }[],
  directDependents: ReadonlyMap<string, ReadonlySet<string>>,
): string[] | undefined {
  const rustOwned = isRustFile(file);
  let owning: { name: string; dir: string } | undefined;
  for (const crate of crates) {
    if (!crate.dir) continue;
    if (file === crate.dir || file.startsWith(crate.dir + "/")) {
      if (!owning || crate.dir.length > owning.dir.length) owning = crate;
    }
  }
  const fixtureOwned =
    owning && isFixtureLike(file) && /(^|\/)tests(?:\/|$)/.test(file);
  if (!rustOwned && !fixtureOwned) return undefined;
  if (!owning) return [];
  return [
    ...new Set([owning.name, ...(directDependents.get(owning.name) ?? [])]),
  ].sort();
}

/** Unmapped bookkeeping: fatal only for plain module sources (or Rust
 * files with no crate) reaching no suite; non-fatal for declarations,
 * generated files and entrypoints reaching no suite. */
type UnmappedClassification = "fatal" | "non-fatal";

function classifyUnmapped(
  file: string,
  suites: ReadonlySet<string>,
  rustCrates: readonly string[] | undefined,
  ctx: TsImpactContext,
): UnmappedClassification | undefined {
  if (ctx.deleted.has(file) || suites.size > 0) return undefined;
  if (rustCrates !== undefined) {
    if (rustCrates.length > 0) return undefined;
    if (file.startsWith("crates/")) return "fatal";
    return ctx.candidateProjects.has(projectPrefixOf(file))
      ? "fatal"
      : "non-fatal";
  }
  if (!isSourceFile(file)) return undefined;
  if (isNonFatalSourceFile(file)) return "non-fatal";
  if (ctx.entryFiles.has(file)) return "non-fatal";
  if (ctx.entryReachable.has(file)) return "non-fatal";
  if (!ctx.candidateProjects.has(projectPrefixOf(file))) return "non-fatal";
  return "fatal";
}

/** Transitive closure of the import graph rooted at entrypoint files. */
function computeEntryReachable(
  importsOf: ReadonlyMap<string, readonly string[]>,
  declaredEntries: ReadonlySet<string>,
): ReadonlySet<string> {
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const file of importsOf.keys()) {
    if (isEntrypointFile(file) || declaredEntries.has(file)) queue.push(file);
  }
  for (const file of declaredEntries) {
    if (importsOf.has(file)) queue.push(file);
  }
  while (queue.length > 0) {
    const current = queue.pop() ?? "";
    for (const next of importsOf.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

interface NormalizedImpactInputs {
  readonly changed: readonly string[];
  readonly importsOf: ReadonlyMap<string, readonly string[]>;
  readonly referencesByTest: ReadonlyMap<string, readonly string[]>;
  readonly deleted: ReadonlySet<string>;
  readonly candidates: ReadonlySet<string>;
  readonly entryFiles: ReadonlySet<string>;
}

/** Normalize changed paths and injected graphs into one sorted shape. */
function normalizeImpactInputs(
  changedFiles: readonly string[],
  inputs: ImpactInputs,
): NormalizedImpactInputs {
  const changed = [
    ...new Set(
      changedFiles.map(normalizeRepoPath).filter((file) => file.length > 0),
    ),
  ].sort();
  const importsOf = new Map<string, string[]>();
  for (const [file, imports] of Object.entries(inputs.importsOf ?? {}))
    importsOf.set(normalizeRepoPath(file), imports.map(normalizeRepoPath));
  const referencesByTest = new Map<string, string[]>();
  for (const [file, refs] of Object.entries(inputs.referencesOf ?? {}))
    referencesByTest.set(normalizeRepoPath(file), refs.map(normalizeRepoPath));
  const deleted = new Set(
    (inputs.deletedFiles ?? []).map(normalizeRepoPath).filter(Boolean),
  );
  const candidates = new Set<string>();
  for (const file of inputs.testFiles ?? []) {
    const normalized = normalizeRepoPath(file);
    if (TEST_FILE_PATTERN.test(normalized) && !deleted.has(normalized))
      candidates.add(normalized);
  }
  for (const file of [
    ...importsOf.keys(),
    ...referencesByTest.keys(),
    ...changed,
  ]) {
    if (TEST_FILE_PATTERN.test(file) && !deleted.has(file))
      candidates.add(file);
  }
  const entryFiles = new Set(
    (inputs.entryFiles ?? []).map(normalizeRepoPath).filter(Boolean),
  );
  return { changed, importsOf, referencesByTest, deleted, candidates, entryFiles };
}

/** Transitive import reachability per candidate suite. */
function computeReachableByTest(
  candidates: ReadonlySet<string>,
  importsOf: ReadonlyMap<string, readonly string[]>,
): ReadonlyMap<string, ReadonlySet<string>> {
  const reachableByTest = new Map<string, Set<string>>();
  for (const test of candidates) {
    const seen = new Set<string>();
    const queue = [...(importsOf.get(test) ?? [])];
    while (queue.length > 0) {
      const current = queue.pop() ?? "";
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of importsOf.get(current) ?? []) queue.push(next);
    }
    reachableByTest.set(test, seen);
  }
  return reachableByTest;
}

/** Rust expansion: normalized crates plus their direct dependents. */
function expandRustCrates(cratesInput: ImpactInputs["crates"]): {
  readonly crates: readonly {
    readonly name: string;
    readonly dir: string;
    readonly dependencies: readonly string[];
  }[];
  readonly directDependents: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const crates = (cratesInput ?? [])
    .map((crate) => ({
      name: crate.name.trim(),
      dir: normalizeRepoPath(crate.dir),
      dependencies: (crate.dependencies ?? []).map((name) => name.trim()),
    }))
    .filter((crate) => crate.name.length > 0);
  const directDependents = new Map<string, Set<string>>();
  for (const crate of crates) {
    for (const dependency of crate.dependencies) {
      const dependents = directDependents.get(dependency) ?? new Set<string>();
      dependents.add(crate.name);
      directDependents.set(dependency, dependents);
    }
  }
  return { crates, directDependents };
}

/** Per-changed-file bookkeeping: TS suites, Rust crates, unmapped notes. */
function collectChangedImpacts(
  changed: readonly string[],
  tsCtx: TsImpactContext,
  crates: readonly { readonly name: string; readonly dir: string }[],
  directDependents: ReadonlyMap<string, ReadonlySet<string>>,
): ImpactSelection {
  const rustImpacts: RustImpact[] = [];
  const rustSelected = new Set<string>();
  const impacts: ChangedImpact[] = [];
  const unmappedSourceFiles: string[] = [];
  const nonFatalSourceFiles: string[] = [];
  const selected = new Set<string>();
  for (const file of changed) {
    if (tsCtx.deleted.has(file) && TEST_FILE_PATTERN.test(file)) continue;
    const suites = tsSuitesForChangedFile(file, tsCtx);
    const rustCrates = rustCratesForChangedFile(file, crates, directDependents);
    if (rustCrates && rustCrates.length > 0) {
      rustImpacts.push({ changedFile: file, crates: rustCrates });
      for (const crate of rustCrates) rustSelected.add(crate);
    }
    const classification = classifyUnmapped(file, suites, rustCrates, tsCtx);
    if (classification === "fatal") unmappedSourceFiles.push(file);
    else if (classification === "non-fatal") nonFatalSourceFiles.push(file);
    if (suites.size > 0) {
      const sorted = [...suites].sort();
      impacts.push({ changedFile: file, suites: sorted });
      for (const suite of sorted) selected.add(suite);
    }
  }
  return {
    selected: [...selected].sort(),
    rustCrates: [...rustSelected].sort(),
    unmappedSourceFiles: unmappedSourceFiles.sort(),
    nonFatalSourceFiles: nonFatalSourceFiles.sort(),
    impacts,
    rustImpacts,
  };
}

/**
 * Pure impact core: a changed suite selects itself, a changed source selects
 * its colocated suites (same directory, same module stem) and every suite
 * whose import graph reaches it, transitively. Selection is sorted and
 * deduplicated; sources reaching no suite are reported as unmapped.
 */
export function selectImpactedSuites(
  changedFiles: readonly string[],
  inputs: ImpactInputs = {},
): ImpactSelection {
  const { changed, importsOf, referencesByTest, deleted, candidates, entryFiles } =
    normalizeImpactInputs(changedFiles, inputs);
  const reachableByTest = computeReachableByTest(candidates, importsOf);
  const { crates, directDependents } = expandRustCrates(inputs.crates);
  const tsCtx: TsImpactContext = {
    candidates,
    reachableByTest,
    referencesByTest,
    deleted,
    entryReachable: computeEntryReachable(importsOf, entryFiles),
    candidateProjects: new Set([...candidates].map(projectPrefixOf)),
    entryFiles,
  };
  return collectChangedImpacts(changed, tsCtx, crates, directDependents);
}


/**
 * The pre-push selector: one line per pushed ref is `<local ref> <local sha>
 * <remote ref> <remote sha>`. An existing range diffs remote..local; a new
 * branch (all-zero remote sha) diffs merge-base(integration tip, local)..local
 * instead of the whole tree. Renames and copies resolve to the new path,
 * deletions stay in the changed set tagged as deleted: a deleted suite never
 * selects itself, a deleted source still maps to surviving impacted suites.
 * Callers may inject `git`, the import graph and the integration ref.
 */
export function resolveAffectedSelection(
  pushInput: string,
  git: GitQuery = defaultGit,
  inputs?: ImpactInputs,
  options: AffectedOptions = {},
): AffectedSelection {
  const changed = new Set<string>();
  const deleted = new Set<string>();
  for (const line of pushInput.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 4) continue;
    const localSha = fields[1];
    const remoteSha = fields[3];
    if (!localSha || /^0+$/.test(localSha)) continue;
    let base = remoteSha ?? "";
    if (/^0+$/.test(base)) {
      const refs = [
        ...new Set([
          options.integrationRef ?? INTEGRATION_REF,
          "origin/HEAD",
          "origin/main",
          "main",
        ]),
      ].filter(Boolean);
      let found = "";
      for (const ref of refs) {
        try {
          found = git(["merge-base", ref, localSha]).trim().split(/\s+/)[0] ?? "";
        } catch {
          found = "";
        }
        if (found) break;
      }
      if (!found) {
        throw new Error(
          `no merge-base between ${refs[0] ?? INTEGRATION_REF} and ${localSha} for new branch`,
        );
      }
      base = found;
    }
    const files = git([
      "diff",
      "--name-status",
      "-M",
      "--diff-filter=ACMRD",
      base,
      localSha,
    ]);
    for (const raw of files.split("\n")) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const parts = trimmed.split("\t");
      const status = parts[0] ?? "";
      if (parts.length >= 2 && /^[A-Z]\d*$/.test(status)) {
        const kind = status.charAt(0);
        if (kind === "D") {
          const gone = normalizeRepoPath(parts[1] ?? "");
          if (gone) {
            changed.add(gone);
            deleted.add(gone);
          }
        } else if (kind === "R" || kind === "C") {
          const surviving = normalizeRepoPath(parts[2] ?? "");
          if (surviving) changed.add(surviving);
        } else {
          const surviving = normalizeRepoPath(parts[1] ?? "");
          if (surviving) changed.add(surviving);
        }
      } else {
        const surviving = normalizeRepoPath(trimmed);
        if (surviving) changed.add(surviving);
      }
    }
  }
  const changedFiles = [...changed].sort();
  const deletedFiles = [...deleted].sort();
  const baseInputs = inputs ?? defaultImpactInputs();
  const selection = selectImpactedSuites(changedFiles, {
    ...baseInputs,
    deletedFiles: [...new Set([...(baseInputs.deletedFiles ?? []), ...deleted])],
  });
  return { ...selection, changedFiles, deletedFiles };
}

interface PackageIndex {
  readonly byName: ReadonlyMap<string, string>;
  readonly exportsByDir: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  readonly dirs: ReadonlySet<string>;
  /** Package names, longest first, for prefix matching a specifier. */
  readonly names: readonly string[];
}

function packageIndex(allFiles: readonly string[]): PackageIndex {
  const byName = new Map<string, string>();
  const exportsByDir = new Map<string, Record<string, unknown>>();
  const dirs = new Set<string>();
  for (const file of allFiles) {
    if (baseOf(file) !== "package.json") continue;
    const dir = dirOf(file);
    if (!dir || dir.includes("node_modules/")) continue;
    dirs.add(dir);
    try {
      const parsed: unknown = JSON.parse(
        readFileSync(join(ROOT, file), "utf8"),
      );
      if (!isRecord(parsed) || typeof parsed.name !== "string") continue;
      byName.set(parsed.name, dir);
      if (isRecord(parsed.exports)) exportsByDir.set(dir, parsed.exports);
    } catch {
      // A directory without a manifest is not a resolvable package.
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  return { byName, exportsByDir, dirs, names };
}

/** An exports target may be a string, a condition map, or a fallback list. */
function exportsTarget(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const target = exportsTarget(entry);
      if (target) return target;
    }
    return undefined;
  }
  if (isRecord(value)) {
    for (const key of ["bun", "node", "import", "default", "types", "require"]) {
      if (key in value) {
        const target = exportsTarget(value[key]);
        if (target) return target;
      }
    }
    for (const entry of Object.values(value)) {
      const target = exportsTarget(entry);
      if (target) return target;
    }
  }
  return undefined;
}

function exportsBaseFor(
  dir: string,
  rest: string,
  packages: PackageIndex,
): string | undefined {
  const exportsMap = packages.exportsByDir.get(dir);
  if (!exportsMap) return undefined;
  const key = rest ? `./${rest}` : ".";
  const direct = exportsTarget(exportsMap[key]);
  if (direct) return normalizeRepoPath(`${dir}/${direct}`);
  for (const [pattern, value] of Object.entries(exportsMap)) {
    const star = pattern.indexOf("*");
    if (star < 0 || !key.startsWith(pattern.slice(0, star))) continue;
    const suffix = pattern.slice(star + 1);
    if (suffix && !key.endsWith(suffix)) continue;
    const captured = key.slice(star, suffix ? -suffix.length : undefined);
    const target = exportsTarget(value)?.replace("*", captured);
    if (target) return normalizeRepoPath(`${dir}/${target}`);
  }
  return undefined;
}

function owningPackageDir(file: string, dirs: ReadonlySet<string>): string {
  const parts = file.split("/");
  for (let length = parts.length - 1; length > 0; length -= 1) {
    const candidate = parts.slice(0, length).join("/");
    if (dirs.has(candidate)) return candidate;
  }
  return "";
}

function resolveCandidates(base: string): string[] {
  const candidates: string[] = SOURCE_FILE_PATTERN.test(base) ? [base] : [];
  // A .js/.jsx/.mjs/.cjs specifier names its TS-family source under
  // bundler resolution (and a built .cjs entry its .ts source).
  const jsLike = /\.(?:mjs|cjs|js|jsx)$/.exec(base);
  if (jsLike) {
    const stem = base.slice(0, -jsLike[0].length);
    for (const ext of RESOLVE_EXTENSIONS) candidates.push(`${stem}${ext}`);
    candidates.push(`${stem}.d.ts`);
  }
  for (const ext of RESOLVE_EXTENSIONS) candidates.push(`${base}${ext}`);
  for (const ext of RESOLVE_EXTENSIONS) {
    candidates.push(`${base}/index${ext}`);
  }
  return candidates;
}

function resolveSpecifier(
  importer: string,
  specifier: string,
  packages: PackageIndex,
): string | undefined {
  const clean = specifier.split(/[?#]/)[0] ?? "";
  if (!clean) return undefined;
  let bases: string[] = [];
  if (clean.startsWith("./") || clean.startsWith("../")) {
    bases = [normalizeRepoPath(`${dirOf(importer)}/${clean}`)];
  } else if (clean.startsWith("~/")) {
    const root = owningPackageDir(importer, packages.dirs);
    if (!root) return undefined;
    const rest = clean.slice(2);
    bases = [`${root}/src/${rest}`, `${root}/${rest}`];
  } else if (clean.startsWith("@/") && importer.startsWith("apps/desktop/")) {
    bases = [`apps/desktop/src/${clean.slice(2)}`];
  } else {
    const name = packages.names.find(
      (entry) => clean === entry || clean.startsWith(entry + "/"),
    );
    const dir = name ? packages.byName.get(name) : undefined;
    if (!dir) {
      if (!clean.includes("/")) return undefined;
      bases = [normalizeRepoPath(clean)];
    } else {
      const rest = clean.slice(name.length).replace(/^\//, "");
      const exported = exportsBaseFor(dir, rest, packages);
      if (exported) bases.push(exported);
      bases.push(
        ...(rest
          ? [`${dir}/src/${rest}`, `${dir}/${rest}`]
          : [`${dir}/src/index`, `${dir}/index`, `${dir}/src`]),
      );
    }
  }
  for (const base of bases) {
    for (const candidate of resolveCandidates(normalizeRepoPath(base))) {
      if (existsSync(join(ROOT, candidate))) return candidate;
    }
  }
  return undefined;
}

function parseCrateManifest(text: string): {
  name: string;
  dependencies: string[];
} | null {
  const name = /^\[package\][\s\S]*?^name\s*=\s*"([^"]+)"/m.exec(text)?.[1];
  if (!name) return null;
  const dependencies: string[] = [];
  let inDependencies = false;
  for (const line of text.split("\n")) {
    const header = /^\[([^\]]+)\]/.exec(line.trim())?.[1] ?? "";
    if (header) inDependencies = header.endsWith("dependencies");
    if (!inDependencies) continue;
    const dependency =
      /^"?([A-Za-z0-9_-]+)"?\s*=\s*\{[^}]*\bpath\s*=/.exec(line.trim())?.[1];
    if (dependency) dependencies.push(dependency);
  }
  return { name, dependencies };
}

/** Real-tree adapter: workspace members and their path dependencies. */
function defaultRustCrates(): RustCrate[] {
  let membersText = "";
  try {
    membersText = readFileSync(join(ROOT, "Cargo.toml"), "utf8");
  } catch {
    return [];
  }
  const membersBlock = /members\s*=\s*\[([\s\S]*?)\]/.exec(membersText)?.[1] ?? "";
  const crates: RustCrate[] = [];
  for (const match of membersBlock.matchAll(/"([^"]+)"/g)) {
    const dir = match[1];
    if (!dir) continue;
    let parsed: { name: string; dependencies: string[] } | null = null;
    try {
      parsed = parseCrateManifest(
        readFileSync(join(ROOT, dir, "Cargo.toml"), "utf8"),
      );
    } catch {
      parsed = null;
    }
    if (parsed) {
      crates.push({ name: parsed.name, dir, dependencies: parsed.dependencies });
    }
  }
  return crates.sort((a, b) => a.dir.localeCompare(b.dir));
}

let cachedDefaultInputs: ImpactInputs | undefined;

/** Real-tree adapter: inventory from git, import graph parsed from sources.
 * Suites also record fixture/corpus paths referenced in their content, and
 * a fixture directory reference covers every file changed under it. */
const QUOTED_TOKEN_PATTERN = /["'`]([^"'`\n]+)["'`]/g;

/** Quoted relative source paths: worker URLs, process-fork entries, joins. */
const QUOTED_RELATIVE_PATH_PATTERN = /["'](\.\.?\/[^"'\n]+\.[a-z0-9]+)["']/g;

function hasShebang(file: string): boolean {
  let fd = -1;
  try {
    fd = openSync(join(ROOT, file), "r");
    const buf = Buffer.alloc(2);
    return readSync(fd, buf, 0, 2, 0) === 2 && buf.toString() === "#!";
  } catch {
    return false;
  } finally {
    if (fd >= 0) closeSync(fd);
  }
}

function fixtureReferencesOf(
  testFile: string,
  text: string,
  allFiles: ReadonlySet<string>,
  allDirs: ReadonlySet<string>,
): string[] {
  const refs = new Set<string>();
  for (const match of text.matchAll(QUOTED_TOKEN_PATTERN)) {
    const token = match[1]?.trim().split(/[?#]/)[0];
    if (!token || token.includes("://") || token.startsWith("data:")) continue;
    let resolved = "";
    if (token.startsWith("./") || token.startsWith("../"))
      resolved = normalizeRepoPath(dirOf(testFile) + "/" + token);
    else if (token.startsWith("/"))
      resolved = normalizeRepoPath(token.slice(1));
    else if (token.includes("/")) resolved = normalizeRepoPath(token);
    else continue;
    if (!resolved || !isFixtureLike(resolved)) continue;
    if (allFiles.has(resolved) || allDirs.has(resolved)) refs.add(resolved);
  }
  return [...refs].sort();
}

/** Source paths a manifest script or workflow invokes directly by path:
 * those files are entries even without a shebang or pattern name. */
/** Vite HTML entries: a script tag's src names its entry module. */
function htmlEntryFiles(
  allFiles: readonly string[],
  allFileSet: ReadonlySet<string>,
): string[] {
  const found = new Set<string>();
  for (const file of allFiles) {
    if (!file.endsWith(".html")) continue;
    let text: string;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    for (const match of text.matchAll(/<script[^>]+src=["']([^"']+)["']/g)) {
      const token = (match[1] ?? "").split(/[?#]/)[0]?.replace(/^\//, "");
      if (!token) continue;
      const prefixes = ["", dirOf(file)];
      let dir = dirOf(file);
      while (dir) {
        dir = dirOf(dir);
        prefixes.push(dir);
      }
      for (const prefix of prefixes) {
        const candidate = normalizeRepoPath(`${prefix}/${token}`);
        if (allFileSet.has(candidate) && SOURCE_FILE_PATTERN.test(candidate))
          found.add(candidate);
      }
    }
  }
  return [...found];
}

function declaredEntryFiles(
  allFiles: readonly string[],
  allFileSet: ReadonlySet<string>,
): string[] {
  const found = new Set<string>();
  const tokenPattern = /[\w./-]+\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)/g;
  const collect = (text: string, relativeTo: string): void => {
    for (const match of text.matchAll(tokenPattern)) {
      const token = match[0];
      for (const candidate of [
        normalizeRepoPath(token),
        normalizeRepoPath(`${relativeTo}/${token}`),
      ]) {
        if (allFileSet.has(candidate) && SOURCE_FILE_PATTERN.test(candidate))
          found.add(candidate);
      }
    }
  };
  for (const file of allFiles) {
    const isManifest = baseOf(file) === "package.json";
    const isWorkflow =
      file.startsWith(".github/workflows/") && /\.ya?ml$/.test(file);
    if (!isManifest && !isWorkflow) continue;
    let text: string;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    if (isManifest) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (isRecord(parsed) && isRecord(parsed.scripts))
          collect(Object.values(parsed.scripts).join("\n"), dirOf(file));
      } catch {
        // A malformed manifest declares no entries.
      }
    } else {
      collect(text, "");
    }
  }
  return [...found].sort();
}

function defaultImpactInputs(): ImpactInputs {
  if (cachedDefaultInputs) return cachedDefaultInputs;
  const allFiles = defaultGit([
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
  ])
    .split("\n")
    .map((file) => normalizeRepoPath(file.trim()))
    .filter(Boolean);
  const allFileSet = new Set(allFiles);
  const allDirs = new Set<string>();
  for (const file of allFiles) {
    let dir = dirOf(file);
    while (dir) {
      allDirs.add(dir);
      dir = dirOf(dir);
    }
  }
  const testFiles = allFiles.filter((file) => TEST_FILE_PATTERN.test(file));
  const packages = packageIndex(allFiles);
  const entryFiles = [
    ...new Set([
      ...allFiles.filter(
        (file) =>
          SOURCE_FILE_PATTERN.test(file) &&
          (isEntrypointFile(file) || hasShebang(file)),
      ),
      ...declaredEntryFiles(allFiles, allFileSet),
      ...htmlEntryFiles(allFiles, allFileSet),
    ]),
  ].sort();
  const importsOf: Record<string, string[]> = {};
  const referencesOf: Record<string, string[]> = {};
  const visited = new Set<string>();
  const queue = [...testFiles, ...entryFiles];
  while (queue.length > 0) {
    const file = queue.pop() ?? "";
    if (!file || visited.has(file)) continue;
    visited.add(file);
    let text: string;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    const resolved = new Set<string>();
    for (const match of text.matchAll(SPECIFIER_PATTERN)) {
      const specifier = match[1];
      if (!specifier) continue;
      const target = resolveSpecifier(file, specifier, packages);
      if (target) resolved.add(target);
    }
    for (const match of text.matchAll(QUOTED_RELATIVE_PATH_PATTERN)) {
      const specifier = match[1];
      if (!specifier) continue;
      const target = resolveSpecifier(file, specifier, packages);
      if (target && SOURCE_FILE_PATTERN.test(target)) resolved.add(target);
    }
    importsOf[file] = [...resolved];
    if (TEST_FILE_PATTERN.test(file)) {
      const refs = fixtureReferencesOf(file, text, allFileSet, allDirs);
      if (refs.length > 0) referencesOf[file] = refs;
    }
    for (const target of resolved) {
      if (!visited.has(target) && SOURCE_FILE_PATTERN.test(target))
        queue.push(target);
    }
  }
  cachedDefaultInputs = {
    testFiles,
    entryFiles,
    importsOf,
    referencesOf,
    crates: defaultRustCrates(),
  };
  return cachedDefaultInputs;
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

export interface SelectedSuiteCounts {
  readonly typescript: number;
  readonly rust: number;
}

export interface SelectionSummary {
  readonly changedPathCount: number;
  readonly selectedSuiteCounts: SelectedSuiteCounts;
  readonly diagnostics: readonly string[];
  readonly nonFatalSourceFiles?: readonly string[];
  readonly deferredRustCrates?: readonly string[];
  readonly deferredRustCommand?: string;
}

export interface DurationSummary {
  readonly schema: 1;
  readonly form: string;
  readonly projects: readonly DurationEntry[];
  readonly selection?: SelectionSummary;
}

/**
 * The Rust backend for this run: `BASALT_CARGO` when set, stock `cargo`
 * otherwise. Unset is the CI and every-other-machine path; there is no PATH
 * detection and no cargo shim.
 */
export function rustBackend(env: NodeJS.ProcessEnv): string {
  const override = env.BASALT_CARGO?.trim();
  return override && override.length > 0 ? override : "cargo";
}

export function rustCommandForCrates(crates: readonly string[]): string {
  return ["cargo", "test", ...crates.flatMap((crate) => ["-p", crate])].join(" ");
}

/** The auditable selection record for an affected run, diagnostics deduplicated. */
export function buildSelectionSummary(
  selection: Pick<AffectedSelection, "changedFiles" | "selected" | "rustCrates"> & {
    readonly nonFatalSourceFiles?: readonly string[];
  },
  diagnostics: readonly string[] = [],
  deferredRustCrates: readonly string[] = [],
): SelectionSummary {
  return {
    changedPathCount: selection.changedFiles.length,
    selectedSuiteCounts: {
      typescript: selection.selected.length,
      rust: selection.rustCrates.length,
    },
    diagnostics: [...new Set(diagnostics)],
    ...(selection.nonFatalSourceFiles && selection.nonFatalSourceFiles.length > 0
      ? { nonFatalSourceFiles: [...selection.nonFatalSourceFiles] }
      : {}),
    ...(deferredRustCrates.length > 0
      ? {
          deferredRustCrates: [...deferredRustCrates],
          deferredRustCommand: rustCommandForCrates(deferredRustCrates),
        }
      : {}),
  };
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
  selection?: SelectionSummary,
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
    ...(selection ? { selection } : {}),
  };
}

function persistSummary(
  logDir: string,
  form: string,
  results: readonly JsonTestResult[],
  selection?: SelectionSummary,
  mergeExisting = false,
): string {
  const summaryPath = join(logDir, SUMMARY_FILE);
  mkdirSync(logDir, { recursive: true });
  const summary = buildDurationSummary(form, results, selection);
  if (mergeExisting && existsSync(summaryPath)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(summaryPath, "utf8"));
      if (isRecord(parsed) && Array.isArray(parsed.projects)) {
        const byName = new Map<string, { durationMs: number; tests: number }>();
        for (const entry of parsed.projects) {
          if (!isRecord(entry) || typeof entry.name !== "string") continue;
          byName.set(entry.name, {
            durationMs: typeof entry.durationMs === "number" ? entry.durationMs : 0,
            tests: typeof entry.tests === "number" ? entry.tests : 0,
          });
        }
        for (const entry of summary.projects) {
          const existing = byName.get(entry.name) ?? { durationMs: 0, tests: 0 };
          existing.durationMs += entry.durationMs;
          existing.tests += entry.tests;
          byName.set(entry.name, existing);
        }
        const prevSelection = isRecord(parsed.selection)
          ? (parsed.selection as unknown as SelectionSummary)
          : undefined;
        const merged: DurationSummary = {
          schema: 1,
          form: typeof parsed.form === "string" ? parsed.form : summary.form,
          projects: [...byName.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, entry]) => ({ name, ...entry })),
          ...(selection ?? prevSelection ? { selection: selection ?? prevSelection } : {}),
        };
        writeFileSync(summaryPath, `${JSON.stringify(merged, null, 2)}\n`);
        return summaryPath;
      }
    } catch {
      // A malformed prior summary is replaced by this run's summary.
    }
  }
  writeFileSync(
    summaryPath,
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  return summaryPath;
}

export interface InvocationOptions {
  readonly form: "bounded" | "full" | "project";
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  readonly logDir: string;
  readonly runner?: string;
  readonly selection?: SelectionSummary;
  readonly mergeExisting?: boolean;
}

export interface InvocationResult {
  readonly status: number;
  readonly diagnostic: string;
  readonly logPath: string;
  readonly summaryPath: string;
}

/** Spawn one fail-fast run, then persist its log and duration summary. */
function executeRun(options: {
  readonly form: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  readonly logDir: string;
  readonly selection?: SelectionSummary;
  readonly mergeExisting?: boolean;
  readonly jsonPath: string;
}): InvocationResult {
  const jsonPath = options.jsonPath;
  mkdirSync(options.logDir, { recursive: true });
  if (existsSync(jsonPath)) rmSync(jsonPath);

  const result = spawnSync(options.command, options.args, {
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
  const output = [
    result.stdout ?? "",
    result.stderr ?? "",
    `[test-command] ${diagnostic} log=${logPath}`,
  ].join("\n");
  if (options.mergeExisting && existsSync(logPath)) {
    appendFileSync(logPath, `\n${output}`);
  } else {
    writeFileSync(logPath, output);
  }
  const summaryPath = persistSummary(
    options.logDir,
    options.form,
    results,
    options.selection,
    options.mergeExisting,
  );

  return { status, diagnostic, logPath, summaryPath };
}

/** Run the JavaScript suites through vitest under the bounded limits. */
export function invoke(options: InvocationOptions): InvocationResult {
  const jsonPath = join(options.logDir, RAW_RESULTS_FILE);
  const reporterFlags = [
    "--reporter=default",
    "--reporter=json",
    `--outputFile.json=${jsonPath}`,
  ];
  return executeRun({
    form: options.form,
    command: options.runner ?? "bash",
    args: options.runner
      ? [...options.args]
      : [
          join(ROOT, "scripts", "with-limits.sh"),
          "light",
          "bunx",
          "vitest",
          "run",
          ...options.args,
          ...reporterFlags,
        ],
    env: options.env,
    timeoutMs: options.timeoutMs,
    logDir: options.logDir,
    selection: options.selection,
    mergeExisting: options.mergeExisting,
    jsonPath,
  });
}

export interface RustInvocationOptions {
  readonly crates: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  readonly logDir: string;
  readonly runner?: string;
  readonly selection?: SelectionSummary;
  readonly mergeExisting?: boolean;
}

/** Argv for a scoped Rust run: bounded limits, then the selected backend. */
export function rustInvocationArgs(
  crates: readonly string[],
  env: NodeJS.ProcessEnv,
): string[] {
  return [
    join(ROOT, "scripts", "with-limits.sh"),
    "light",
    rustBackend(env),
    "test",
    ...crates.flatMap((crate) => ["-p", crate]),
  ];
}

/** Run Rust suites scoped to the impacted crates under the same bounded limits. */
export function invokeRustCrates(
  options: RustInvocationOptions,
): InvocationResult {
  const cargoArgs = [
    "test",
    ...options.crates.flatMap((crate) => ["-p", crate]),
  ];
  const jsonPath = join(options.logDir, RAW_RESULTS_FILE);
  return executeRun({
    form: "affected",
    command: options.runner ?? "bash",
    args: options.runner
      ? cargoArgs
      : rustInvocationArgs(options.crates, options.env),
    env: options.env,
    timeoutMs: options.timeoutMs,
    logDir: options.logDir,
    selection: options.selection,
    mergeExisting: options.mergeExisting,
    jsonPath,
  });
}

interface ParsedFlags {
  readonly optIn: boolean;
  readonly deferRust: boolean;
  readonly logDir?: string;
  readonly runner?: string;
  readonly timeoutMs?: number;
  readonly positional: string[];
}

function parseFlags(rest: readonly string[]): ParsedFlags {
  const positional: string[] = [];
  let optIn = false;
  let deferRust = false;
  let logDir: string | undefined;
  let runner: string | undefined;
  let timeoutMs: number | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? "";
    if (arg === FULL_OPT_IN) {
      optIn = true;
    } else if (arg === DEFER_RUST_FLAG) {
      deferRust = true;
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
    } else {
      positional.push(arg);
    }
  }
  return { optIn, deferRust, logDir, runner, timeoutMs, positional };
}

export interface MainDeps {
  readonly git?: GitQuery;
  readonly impactInputs?: ImpactInputs;
  readonly integrationRef?: string;
}

function affectedSelectionDiagnostics(
  selection: AffectedSelection,
  deferRust: boolean,
): string[] {
  const diagnostics: string[] = [];
  if (selection.unmappedSourceFiles.length > 0) {
    diagnostics.push(DIAGNOSTICS.UNMAPPED_SOURCE_FILE);
  }
  if (
    selection.unmappedSourceFiles.length === 0 &&
    selection.selected.length === 0 &&
    selection.rustCrates.length === 0
  ) {
    diagnostics.push(DIAGNOSTICS.NO_IMPACTED_SUITES);
  }
  if (deferRust && selection.rustCrates.length > 0) {
    diagnostics.push(DIAGNOSTICS.RUST_DEFERRED);
  }
  return diagnostics;
}

function printImpactLines(selection: AffectedSelection): void {
  for (const impact of selection.impacts) {
    process.stdout.write(
      `[test-command] impact ${impact.changedFile} -> ${impact.suites.join(", ")}\n`,
    );
  }
  for (const impact of selection.rustImpacts) {
    process.stdout.write(
      `[test-command] impact ${impact.changedFile} -> rust:${impact.crates.join(", rust:")}\n`,
    );
  }
}

type AffectedPreparation =
  | {
      readonly kind: "ready";
      readonly args: string[];
      readonly rustCrates: readonly string[];
      readonly selectionSummary: SelectionSummary;
    }
  | { readonly kind: "exit"; readonly code: number };

/** Resolve, summarize and persist an affected selection, or exit early. */
function prepareAffectedRun(options: {
  readonly flags: ParsedFlags;
  readonly env: NodeJS.ProcessEnv;
  readonly logDir: string;
  readonly deps: MainDeps;
  readonly fail: (diagnostic: string, detail: string) => number;
}): AffectedPreparation {
  const { flags, env, logDir, deps, fail } = options;
  const pushInput = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
  if (pushInput.trim().length === 0) {
    persistSummary(
      logDir,
      "affected",
      [],
      buildSelectionSummary(
        { changedFiles: [], selected: [], rustCrates: [] },
        [DIAGNOSTICS.EMPTY_STDIN],
      ),
    );
    return {
      kind: "exit",
      code: fail(
        DIAGNOSTICS.EMPTY_STDIN,
        "affected expects pre-push ref lines on stdin; empty stdin cannot select suites",
      ),
    };
  }
  let selection: AffectedSelection;
  try {
    selection = resolveAffectedSelection(
      pushInput,
      deps.git,
      deps.impactInputs,
      { integrationRef: deps.integrationRef },
    );
  } catch (error) {
    // Malformed selection input is a diagnostic, not an exception: the
    // summary is still emitted so the failed run leaves an auditable record.
    persistSummary(
      logDir,
      "affected",
      [],
      buildSelectionSummary(
        { changedFiles: [], selected: [], rustCrates: [] },
        [DIAGNOSTICS.SELECTION_FAILED],
      ),
    );
    return {
      kind: "exit",
      code: fail(
        DIAGNOSTICS.SELECTION_FAILED,
        error instanceof Error ? error.message : String(error),
      ),
    };
  }
  const deferRust = flags.deferRust || env[DEFER_RUST_ENV] === "1";
  const selectionSummary = buildSelectionSummary(
    selection,
    affectedSelectionDiagnostics(selection, deferRust),
    deferRust ? selection.rustCrates : [],
  );
  if (selection.unmappedSourceFiles.length > 0) {
    persistSummary(logDir, "affected", [], selectionSummary);
    return {
      kind: "exit",
      code: fail(
        DIAGNOSTICS.UNMAPPED_SOURCE_FILE,
        `no impacted suites for changed source: ${selection.unmappedSourceFiles.join(", ")}`,
      ),
    };
  }
  if (selection.selected.length === 0 && selection.rustCrates.length === 0) {
    persistSummary(logDir, "affected", [], selectionSummary);
    process.stdout.write(
      `[test-command] ${DIAGNOSTICS.NO_IMPACTED_SUITES} no impacted suites selected\n`,
    );
    return { kind: "exit", code: 0 };
  }
  printImpactLines(selection);
  return {
    kind: "ready",
    args: [...selection.selected],
    rustCrates: selection.rustCrates,
    selectionSummary,
  };
}

export function main(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
  deps: MainDeps = {},
): number {
  const form = argv[0];
  const flags = parseFlags(argv.slice(1));
  const fail = (diagnostic: string, detail: string): number => {
    process.stderr.write(`[test-command] ${diagnostic} ${detail}\n`);
    return 2;
  };

  if (
    form !== "bounded" &&
    form !== "affected" &&
    form !== "full" &&
    form !== "project"
  ) {
    return fail(
      DIAGNOSTICS.UNKNOWN_FORM,
      `unknown form '${form ?? ""}'; use bounded, affected, project or full`,
    );
  }

  if (
    form === "full" &&
    !fullSuitePermitted(env, flags.optIn || env[FULL_OPT_IN_ENV] === "1")
  ) {
    return fail(
      DIAGNOSTICS.FULL_SUITE_REFUSED,
      `the full suite is CI-owned; use ${BOUNDED_COMMAND} for agent verification or pass ${FULL_OPT_IN} for the one serial run`,
    );
  }

  const logDir = flags.logDir ?? env.BASALT_TEST_LOG_DIR ?? DEFAULT_LOG_DIR;
  let runForm: "bounded" | "full" | "project";
  let args: string[];
  let rustCrates: readonly string[] = [];
  let selectionSummary: SelectionSummary | undefined;
  if (form === "affected") {
    const prepared = prepareAffectedRun({ flags, env, logDir, deps, fail });
    if (prepared.kind === "exit") return prepared.code;
    args = prepared.args;
    rustCrates = prepared.rustCrates;
    selectionSummary = prepared.selectionSummary;
    runForm = "bounded";
  } else if (form === "project") {
    const selector = PROJECT_SELECTORS.find(
      (entry) => entry.key === flags.positional[0],
    );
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

  if (runForm === "bounded" && args.length === 0 && rustCrates.length === 0) {
    process.stderr.write(
      `[test-command] ${DIAGNOSTICS.NO_TEST_FILES} no test files selected; nothing to run\n`,
    );
    return 0;
  }

  const envTimeout = Number(env.BASALT_TEST_TIMEOUT_MS ?? 0);
  const timeoutMs = resolveTimeoutMs({
    form,
    selectedCount:
      runForm === "bounded" ? args.length + rustCrates.length : 0,
    flagTimeoutMs: flags.timeoutMs,
    envTimeoutMs: envTimeout,
  });
  const runner = flags.runner ?? env.BASALT_TEST_RUNNER;

  let result: InvocationResult | undefined;
  if (args.length > 0 || form !== "affected") {
    result = invoke({
      form: runForm,
      args,
      env,
      timeoutMs,
      logDir,
      runner,
      selection: selectionSummary,
    });
    process.stdout.write(
      `[test-command] ${result.diagnostic} summary=${result.summaryPath} log=${result.logPath}\n`,
    );
    if (result.status !== 0) return result.status;
  }
  const deferRustRun =
    form === "affected" &&
    (flags.deferRust || env[DEFER_RUST_ENV] === "1");
  if (rustCrates.length > 0 && deferRustRun) {
    const command = rustCommandForCrates(rustCrates);
    process.stdout.write(
      `[test-command] ${DIAGNOSTICS.RUST_DEFERRED} rust deferred to CI/orchestrator: ${command}\n`,
    );
    if (!result) {
      const summaryPath = persistSummary(logDir, "affected", [], selectionSummary);
      process.stdout.write(`[test-command] summary=${summaryPath}\n`);
    }
    return 0;
  }
  if (rustCrates.length > 0) {
    result = invokeRustCrates({
      crates: rustCrates,
      env,
      timeoutMs,
      logDir,
      runner,
      selection: selectionSummary,
      mergeExisting: args.length > 0,
    });
    process.stdout.write(
      `[test-command] ${result.diagnostic} summary=${result.summaryPath} log=${result.logPath}\n`,
    );
    if (result.status !== 0) return result.status;
  }
  return result?.status ?? 0;
}

if (import.meta.main) process.exit(main());
