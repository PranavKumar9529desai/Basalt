#!/usr/bin/env bun
/**
 * Test-durations trend: latest published durations vs the committed baseline.
 *
 * Reads two test-command duration summaries (see test-command.ts; only
 * the durations section is compared, every other section is ignored) and
 * emits a per-project and total delta report. Growth beyond the stated
 * tolerance is a WARNING line in the report, and the process still exits
 * 0: a tolerance breach is a diagnostic, not a gate failure. A missing
 * durations file in a compare run is likewise a WARNING report with exit
 * 0 (the nightly trend job is diagnostic only and must never gate-fail).
 * Exit 1 is reserved for malformed present input.
 *
 *   bun scripts/bench/test-durations-trend.ts \
 *     [--baseline docs/research/test-durations-baseline.json] \
 *     [--current .basalt/test-command/durations.json] \
 *     [--out <dir>]
 *
 * The baseline moves only by reviewed change. There is no bot commit and
 * no automatic update: the one path that rewrites the baseline is an
 * explicit `--update-baseline` run by a human, whose diff is then reviewed
 * and committed like any other change. To re-seed, run `--update-baseline`
 * against the first nightly full-form durations artifact (or a real local
 * full-form durations.json when no published artifact exists yet) and
 * commit that reviewed change.
 *
 *   bun scripts/bench/test-durations-trend.ts --update-baseline \
 *     --current <published durations.json> [--baseline <path>]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { DurationEntry, DurationSummary } from "../../test-command";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const DEFAULT_BASELINE = join(ROOT, "docs/research/test-durations-baseline.json");
const DEFAULT_CURRENT = join(ROOT, ".basalt/test-command/durations.json");
const DEFAULT_TOLERANCE_PERCENT = 20;
/** Absolute noise floor (ms): a growth warning needs to clear both bars. */
const TOLERANCE_FLOOR_MS = 250;

type ProjectStatus = "changed" | "added" | "removed";

interface ProjectDelta {
  readonly name: string;
  readonly status: ProjectStatus;
  readonly baselineMs: number | null;
  readonly currentMs: number | null;
  readonly deltaMs: number | null;
  readonly deltaPercent: number | null;
  readonly testsDelta: number | null;
}

interface TrendSide {
  readonly form: string;
  readonly totalMs: number;
  readonly projectCount: number;
}

interface TrendReport {
  readonly baseline: TrendSide;
  readonly current: TrendSide;
  readonly tolerancePercent: number;
  readonly toleranceFloorMs: number;
  readonly projects: readonly ProjectDelta[];
  readonly total: {
    readonly baselineMs: number;
    readonly currentMs: number;
    readonly deltaMs: number;
    readonly deltaPercent: number;
  };
  readonly warnings: readonly string[];
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read one decoded summary down to the fields the comparison actually
 * uses (project name, duration, test count, form label). Every other
 * section or field is tolerated and ignored.
 */
function parseDurationSummary(value: unknown, label: string): DurationSummary {
  if (!isRecord(value)) throw new Error(label + ": summary is not a JSON object");
  if (!Array.isArray(value.projects)) throw new Error(label + ": projects is not an array");
  const projects: DurationEntry[] = value.projects.map((entry, i) => {
    if (!isRecord(entry)) throw new Error(label + ": projects[" + i + "] is not an object");
    const { name, durationMs, tests } = entry;
    if (typeof name !== "string" || name === "") {
      throw new Error(label + ": projects[" + i + "].name is missing");
    }
    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
      throw new Error(label + ": projects[" + i + "].durationMs is invalid");
    }
    if (typeof tests !== "number" || !Number.isFinite(tests) || tests < 0) {
      throw new Error(label + ": projects[" + i + "].tests is invalid");
    }
    return { name, durationMs, tests };
  });
  projects.sort((a, b) => a.name.localeCompare(b.name));
  return { schema: 1, form: typeof value.form === "string" ? value.form : "", projects };
}

function readSummary(path: string, label: string): DurationSummary {
  if (!existsSync(path)) throw new Error(label + ": summary not found at " + path);
  let decoded: unknown;
  try {
    decoded = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(label + ": summary at " + path + " is not valid JSON");
  }
  return parseDurationSummary(decoded, label);
}

const breaches = (deltaMs: number, deltaPercent: number, tolerancePercent: number): boolean =>
  deltaPercent > tolerancePercent && deltaMs > TOLERANCE_FLOOR_MS;

export function compareDurations(
  baseline: DurationSummary,
  current: DurationSummary,
  tolerancePercent: number = DEFAULT_TOLERANCE_PERCENT,
): TrendReport {
  const baseByName = new Map(baseline.projects.map((p) => [p.name, p]));
  const currentByName = new Map(current.projects.map((p) => [p.name, p]));
  const names = [...new Set([...baseByName.keys(), ...currentByName.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );
  const warnings: string[] = [];
  const projects: ProjectDelta[] = names.map((name) => {
    const before = baseByName.get(name);
    const after = currentByName.get(name);
    if (!before) {
      if (after !== undefined && after.durationMs > TOLERANCE_FLOOR_MS) {
        warnings.push("WARNING " + name + " added (+" + round2(after.durationMs) + "ms)");
      }
      return {
        name,
        status: "added" as const,
        baselineMs: null,
        currentMs: after === undefined ? null : after.durationMs,
        deltaMs: null,
        deltaPercent: null,
        testsDelta: null,
      };
    }
    if (!after) {
      return {
        name,
        status: "removed" as const,
        baselineMs: before.durationMs,
        currentMs: null,
        deltaMs: null,
        deltaPercent: null,
        testsDelta: null,
      };
    }
    const deltaMs = round2(after.durationMs - before.durationMs);
    const deltaPercent =
      before.durationMs > 0 ? round2((deltaMs / before.durationMs) * 100) : 0;
    if (breaches(deltaMs, deltaPercent, tolerancePercent)) {
      warnings.push(
        "WARNING " + name + " grew " + deltaPercent.toFixed(2) + "% (+" + deltaMs +
          "ms) beyond " + tolerancePercent + "% tolerance",
      );
    }
    return {
      name,
      status: "changed" as const,
      baselineMs: before.durationMs,
      currentMs: after.durationMs,
      deltaMs,
      deltaPercent,
      testsDelta: after.tests - before.tests,
    };
  });

  const totalMs = (side: DurationSummary): number =>
    round2(side.projects.reduce((sum, p) => sum + p.durationMs, 0));
  const baselineMs = totalMs(baseline);
  const currentMs = totalMs(current);
  const deltaMs = round2(currentMs - baselineMs);
  const deltaPercent = baselineMs > 0 ? round2((deltaMs / baselineMs) * 100) : 0;
  if (breaches(deltaMs, deltaPercent, tolerancePercent)) {
    warnings.push(
      "WARNING total grew " + deltaPercent.toFixed(2) + "% (+" + deltaMs +
        "ms) beyond " + tolerancePercent + "% tolerance",
    );
  }

  return {
    baseline: { form: baseline.form, totalMs: baselineMs, projectCount: baseline.projects.length },
    current: { form: current.form, totalMs: currentMs, projectCount: current.projects.length },
    tolerancePercent,
    toleranceFloorMs: TOLERANCE_FLOOR_MS,
    projects,
    total: { baselineMs, currentMs, deltaMs, deltaPercent },
    warnings,
  };
}

const fmtMs = (value: number | null): string => (value === null ? "-" : value.toFixed(2));
const fmtPercent = (value: number | null): string =>
  value === null ? "-" : (value >= 0 ? "+" : "") + value.toFixed(2) + "%";
const fmtSigned = (value: number): string => (value >= 0 ? "+" : "") + value.toFixed(2);

export function renderTrendMarkdown(report: TrendReport): string {
  const lines = [
    "# Test durations trend",
    "",
    "baseline: form=" + report.baseline.form +
      " total=" + report.baseline.totalMs.toFixed(2) + "ms projects=" + report.baseline.projectCount,
    "current: form=" + report.current.form +
      " total=" + report.current.totalMs.toFixed(2) + "ms projects=" + report.current.projectCount,
    "tolerance " + report.tolerancePercent + "% (and >" + report.toleranceFloorMs +
      "ms) growth is a warning, not a gate failure",
    "",
    ...report.warnings,
    ...(report.warnings.length ? [""] : []),
    "| project | status | baseline ms | current ms | delta ms | delta | tests delta |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ...report.projects.map((p) =>
      "| " + p.name + " | " + p.status + " | " + fmtMs(p.baselineMs) + " | " +
      fmtMs(p.currentMs) + " | " + fmtMs(p.deltaMs) + " | " + fmtPercent(p.deltaPercent) +
      " | " + (p.testsDelta === null ? "-" : p.testsDelta) + " |",
    ),
    "",
    "total: " + report.total.baselineMs.toFixed(2) + "ms -> " +
      report.total.currentMs.toFixed(2) + "ms (" + fmtPercent(report.total.deltaPercent) +
      ", " + fmtSigned(report.total.deltaMs) + "ms)",
    "",
  ];
  return lines.join("\n") + "\n";
}

interface Cli {
  baselinePath: string;
  currentPath: string;
  out: string | null;
  updateBaseline: boolean;
}

function parseCli(argv: string[]): Cli {
  const valueOf = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    if (i < 0) return undefined;
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) throw new Error(name + " needs a value");
    return value;
  };
  const known = ["--baseline", "--current", "--out", "--update-baseline"];
  for (const arg of argv) {
    if (arg.startsWith("--") && !known.includes(arg)) throw new Error("unknown flag '" + arg + "'");
  }
  const outRaw = valueOf("--out");
  return {
    baselinePath: resolve(valueOf("--baseline") ?? DEFAULT_BASELINE),
    currentPath: resolve(valueOf("--current") ?? DEFAULT_CURRENT),
    out: outRaw === undefined ? null : resolve(outRaw),
    updateBaseline: argv.includes("--update-baseline"),
  };
}

function missingReport(missing: string): TrendReport {
  const side: TrendSide = { form: "missing", totalMs: 0, projectCount: 0 };
  return {
    baseline: side,
    current: side,
    tolerancePercent: DEFAULT_TOLERANCE_PERCENT,
    toleranceFloorMs: TOLERANCE_FLOOR_MS,
    projects: [],
    total: { baselineMs: 0, currentMs: 0, deltaMs: 0, deltaPercent: 0 },
    warnings: [
      "WARNING durations summary missing at " + missing +
        "; trend skipped (diagnostic only, not a gate failure)",
    ],
  };
}

function writeReport(out: string | null, report: TrendReport): string {
  const markdown = renderTrendMarkdown(report);
  if (out !== null) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "trend.json"), JSON.stringify(report, null, 2) + "\n");
    writeFileSync(join(out, "trend.md"), markdown);
  }
  return markdown;
}

if (import.meta.main) {
  try {
    const cli = parseCli(process.argv.slice(2));
    if (cli.updateBaseline) {
      const current = readSummary(cli.currentPath, "current");
      mkdirSync(dirname(cli.baselinePath), { recursive: true });
      writeFileSync(cli.baselinePath, JSON.stringify(current, null, 2) + "\n");
      console.log("[durations-trend] baseline updated from " + cli.currentPath + ": " + cli.baselinePath);
    } else if (!existsSync(cli.currentPath)) {
      console.log(writeReport(cli.out, missingReport(cli.currentPath)));
    } else if (!existsSync(cli.baselinePath)) {
      console.log(writeReport(cli.out, missingReport(cli.baselinePath)));
    } else {
      const baseline = readSummary(cli.baselinePath, "baseline");
      const current = readSummary(cli.currentPath, "current");
      console.log(writeReport(cli.out, compareDurations(baseline, current)));
    }
  } catch (err) {
    console.error("[durations-trend] " + (err instanceof Error ? err.message : String(err)));
    process.exit(1);
  }
}