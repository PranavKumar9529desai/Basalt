/**
 * Benchmark measurement-validity checks shared by the memory-attribution
 * harness, the packaged prod-bench runner, and the editor-isolation runner.
 *
 * [derived] From Basalt's benchmark validity protocol (`scripts/bench/README.md`):
 * a benchmark number is only meaningful when the host was not overloaded,
 * the window was visible, and the rAF-driven frame probes did not fall back
 * to their timeout path. Every artifact therefore records the host loadavg,
 * the window visibility/focus samples, and the rAF timeout count, and flags
 * `valid: false` with explicit `invalidReasons` when the environment
 * invalidated the measurement.
 */
import {
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { availableParallelism, cpus, loadavg } from "node:os";
import { join } from "node:path";

export interface LoadAvgSample {
  one: number;
  five: number;
  fifteen: number;
}

export interface HostLoadavg extends LoadAvgSample {
  cpus: number;
}

export interface WindowStateSample {
  visibilityState: string;
  hidden: boolean;
  hasFocus: boolean;
}

export interface WindowStateSummary {
  samples: number;
  visibilityStates: string[];
  hiddenSamples: number;
  unfocusedSamples: number;
  everHidden: boolean;
  everUnfocused: boolean;
}

export interface EvaluateEnvironmentInput {
  loadavg: HostLoadavg | null;
  window: WindowStateSummary | null;
  rafTimeouts: number;
  rafTimeoutSources?: readonly string[];
  maxLoadPerCpu?: number;
}

export interface BenchEnvironment {
  loadavg: HostLoadavg | null;
  window: WindowStateSummary | null;
  rafTimeouts: number;
  rafTimeoutSources: string[];
  maxLoadPerCpu: number;
  valid: boolean;
  invalidReasons: string[];
}

export interface BenchValidityArtifact {
  environment: BenchEnvironment | null;
  valid: boolean;
  invalidReasons: string[];
}

/** Parse the first three fields of `/proc/loadavg`. */
export function parseLoadavg(text: string): LoadAvgSample | null {
  const parts = text.trim().split(/\s+/);
  if (parts.length < 3) return null;
  const one = Number(parts[0]);
  const five = Number(parts[1]);
  const fifteen = Number(parts[2]);
  if (!Number.isFinite(one) || !Number.isFinite(five) || !Number.isFinite(fifteen)) {
    return null;
  }
  return { one, five, fifteen };
}

function cpuCount(): number {
  try {
    const available =
      typeof availableParallelism === "function"
        ? availableParallelism()
        : cpus().length;
    return Math.max(1, available);
  } catch {
    return 1;
  }
}

/** Read host loadavg from `/proc/loadavg` (or the OS fallback) with CPU count. */
export function readHostLoadavg(procPath = "/proc/loadavg"): HostLoadavg {
  let sample: LoadAvgSample | null = null;
  try {
    sample = parseLoadavg(readFileSync(procPath, "utf8"));
  } catch {
    // Non-Linux hosts have no /proc/loadavg; fall back to os.loadavg().
  }
  if (!sample) {
    const [one, five, fifteen] = loadavg();
    sample = { one, five, fifteen };
  }
  return { ...sample, cpus: cpuCount() };
}

/** Combine two loadavg samples into the peak reading for the run. */
export function maxLoadavg(
  first: HostLoadavg | null,
  second: HostLoadavg | null,
): HostLoadavg | null {
  if (!first) return second;
  if (!second) return first;
  return {
    one: Math.max(first.one, second.one),
    five: Math.max(first.five, second.five),
    fifteen: Math.max(first.fifteen, second.fifteen),
    cpus: first.cpus || second.cpus,
  };
}

/** Normalize a CDP `Runtime.evaluate` window sample. */
export function parseWindowState(raw: unknown): WindowStateSample | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const visibilityState =
    typeof record.visibilityState === "string"
      ? record.visibilityState
      : record.hidden === true
        ? "hidden"
        : "visible";
  const hidden =
    typeof record.hidden === "boolean"
      ? record.hidden
      : visibilityState !== "visible";
  const hasFocus =
    typeof record.hasFocus === "boolean"
      ? record.hasFocus
      : typeof record.focused === "boolean"
        ? record.focused
        : false;
  return { visibilityState, hidden, hasFocus };
}

export function summarizeWindowStates(
  samples: readonly WindowStateSample[],
): WindowStateSummary {
  const visibilityStates: string[] = [];
  let hiddenSamples = 0;
  let unfocusedSamples = 0;
  for (const sample of samples) {
    if (!visibilityStates.includes(sample.visibilityState)) {
      visibilityStates.push(sample.visibilityState);
    }
    if (sample.hidden || sample.visibilityState !== "visible") hiddenSamples += 1;
    if (!sample.hasFocus) unfocusedSamples += 1;
  }
  return {
    samples: samples.length,
    visibilityStates,
    hiddenSamples,
    unfocusedSamples,
    everHidden: hiddenSamples > 0,
    everUnfocused: unfocusedSamples > 0,
  };
}

/**
 * Decide whether a run is valid evidence.
 *
 * Invalid when the 1-minute loadavg exceeds `cpus * maxLoadPerCpu`, when any
 * rAF probe hit its timeout, or when the window was ever hidden/occluded. An
 * unfocused but visible window with zero timeouts is recorded but allowed.
 */
export function evaluateEnvironment(
  input: EvaluateEnvironmentInput,
): BenchEnvironment {
  const maxLoadPerCpu = input.maxLoadPerCpu ?? 1;
  const rafTimeoutSources = [...(input.rafTimeoutSources ?? [])];
  const invalidReasons: string[] = [];

  if (input.loadavg) {
    const threshold = input.loadavg.cpus * maxLoadPerCpu;
    if (input.loadavg.one > threshold) {
      invalidReasons.push(
        `host-load: 1-min loadavg ${input.loadavg.one.toFixed(2)} exceeds ` +
          `${threshold.toFixed(2)} (${input.loadavg.cpus} CPUs x ${maxLoadPerCpu})`,
      );
    }
  }
  if (input.rafTimeouts > 0) {
    const sources =
      rafTimeoutSources.length > 0
        ? ` (${rafTimeoutSources.join(", ")})`
        : "";
    invalidReasons.push(
      `raf-timeouts: ${input.rafTimeouts} frame timeout(s) recorded${sources}`,
    );
  }
  if (input.window?.everHidden) {
    invalidReasons.push(
      `window-hidden: window was hidden in ${input.window.hiddenSamples}/${input.window.samples} samples`,
    );
  }

  return {
    loadavg: input.loadavg,
    window: input.window,
    rafTimeouts: input.rafTimeouts,
    rafTimeoutSources,
    maxLoadPerCpu,
    valid: invalidReasons.length === 0,
    invalidReasons,
  };
}

const TIMEOUT_HEADERS = new Set(["timeouts", "frame timeouts"]);
const SEPARATOR_CELL = /^:?-{2,}:?$/;

function parseMarkdownCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function normalizeHeader(cell: string): string {
  return cell.replace(/[`*_]/g, "").trim().toLowerCase();
}

/**
 * Sum the rAF timeout counts from every markdown table whose header has a
 * `timeouts` or `frame timeouts` column. Reports without such a column count
 * as zero.
 */
export function parseRafTimeoutsFromMarkdown(markdown: string): number {
  const lines = markdown.split(/\r?\n/);
  let total = 0;
  let block: string[] = [];
  const flush = () => {
    if (block.length >= 2) {
      const header = parseMarkdownCells(block[0]!);
      const separator = parseMarkdownCells(block[1]!);
      if (separator.every((cell) => SEPARATOR_CELL.test(cell))) {
        const timeoutColumn = header.findIndex((cell) =>
          TIMEOUT_HEADERS.has(normalizeHeader(cell)),
        );
        if (timeoutColumn >= 0) {
          for (const row of block.slice(2)) {
            const cells = parseMarkdownCells(row);
            if (cells.length <= timeoutColumn) continue;
            const raw = cells[timeoutColumn]!.replace(/[`*]/g, "").trim();
            if (/^\d+$/.test(raw)) total += Number(raw);
          }
        }
      }
    }
    block = [];
  };
  for (const line of lines) {
    if (line.trim().startsWith("|")) {
      block.push(line);
    } else {
      flush();
    }
  }
  flush();
  return total;
}

/** Snapshot `.md` report mtimes in `dir` before a benchmark run starts. */
export function snapshotReportMtimes(dir: string): Record<string, number> {
  const snapshot: Record<string, number> = {};
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return snapshot;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    try {
      snapshot[entry.name] = statSync(join(dir, entry.name)).mtimeMs;
    } catch {
      // A report removed mid-scan is simply absent from the snapshot.
    }
  }
  return snapshot;
}

export interface RafTimeoutCollection {
  rafTimeouts: number;
  sources: string[];
}

/** Collect rAF timeout counts from reports created/rewritten since `before`. */
export function collectRafTimeoutsSince(
  dir: string,
  before: Readonly<Record<string, number>>,
): RafTimeoutCollection {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return { rafTimeouts: 0, sources: [] };
  }
  let rafTimeouts = 0;
  const sources: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const full = join(dir, entry.name);
    let mtimeMs: number;
    try {
      mtimeMs = statSync(full).mtimeMs;
    } catch {
      continue;
    }
    const previous = before[entry.name];
    if (previous !== undefined && mtimeMs <= previous) continue;
    let markdown: string;
    try {
      markdown = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    const count = parseRafTimeoutsFromMarkdown(markdown);
    if (count > 0) {
      rafTimeouts += count;
      sources.push(entry.name);
    }
  }
  sources.sort();
  return { rafTimeouts, sources };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extract top-level validity fields written by memory-attribution. */
export function extractBenchValidity(
  raw: unknown,
): BenchValidityArtifact | null {
  if (!isRecord(raw)) return null;
  const environment = isRecord(raw.environment)
    ? (raw.environment as unknown as BenchEnvironment)
    : null;
  const valid =
    typeof raw.valid === "boolean"
      ? raw.valid
      : typeof environment?.valid === "boolean"
        ? environment.valid
        : null;
  const reasonsRaw = Array.isArray(raw.invalidReasons)
    ? raw.invalidReasons
    : environment && Array.isArray(environment.invalidReasons)
      ? environment.invalidReasons
      : null;
  if (valid === null || reasonsRaw === null) return null;
  return {
    environment,
    valid,
    invalidReasons: reasonsRaw.filter(
      (reason): reason is string => typeof reason === "string",
    ),
  };
}

/** Read validity fields from a `result.json` artifact, or null if absent. */
export function readBenchValidity(path: string): BenchValidityArtifact | null {
  try {
    return extractBenchValidity(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}

/** Resolve recorded validity from `result.json` or evaluate current host state. */
export function resolveBenchEnvironment(
  resultPath: string,
  reportText: string,
): BenchEnvironment {
  const recorded = readBenchValidity(resultPath);
  if (recorded?.environment) {
    return {
      ...recorded.environment,
      valid: recorded.valid,
      invalidReasons: recorded.invalidReasons,
    };
  }
  return evaluateEnvironment({
    loadavg: readHostLoadavg(),
    window: null,
    rafTimeouts: parseRafTimeoutsFromMarkdown(reportText),
  });
}
