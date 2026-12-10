#!/usr/bin/env bun
/**
 * Paired scorecard for a falsification probe on the `editor-isolation` surface.
 *
 * Reads archived suite-run reports (the verbatim copies written by the canonical
 * runner), pairs one isolation tier as the cost-present baseline with another as
 * the neutralized probe, and writes a checkable artifact. No measurement,
 * sampling, phase, gate or assertion logic lives here: every number is read
 * from the harness's own stat rows.
 *
 *   bun scripts/bench/scorecard.ts \
 *     --run docs/benchmarks/<date>-probe/r1 --run docs/benchmarks/<date>-probe/r2 \
 *     --baseline-tier +live-preview:1MB --probe-tier base:1MB \
 *     --label live-preview --out docs/benchmarks/<date>-probe
 *
 *   bun scripts/bench/scorecard.ts --check docs/benchmarks/<date>-probe/scorecard.json
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ISOLATION_REPORT_FILE } from "./report-path";

export type MetricKey =
  | "dispatchP95Ms"
  | "frameP95Ms"
  | "buildsPerKey"
  | "rangesPerKey"
  | "docBytesPerKey";

export type Direction = "improved" | "worsened" | "unchanged" | "mixed";
export type Result = "improvement" | "regression" | "trade" | "inconclusive";

export interface MetricRange {
  min: number;
  max: number;
}

export interface MetricScorecard {
  baseline: MetricRange;
  probe: MetricRange;
  direction: Direction;
}

export interface ScorecardSide {
  tier: string;
  runs: string[];
}

export interface Scorecard {
  version: 1;
  surface: "editor-isolation";
  label: string;
  baseline: ScorecardSide;
  probe: ScorecardSide;
  /** Every source report, with the hash of the bytes the numbers came from. */
  observations: { report: string; sha256: string }[];
  metrics: Record<MetricKey, MetricScorecard>;
  result: Result;
  gate: {
    exceededScenariosPerRun: number[];
    verdict: "unchanged" | "varied";
  };
  complete: boolean;
}

interface MetricSpec {
  key: MetricKey;
  column: string;
  digits: number;
  pattern: RegExp;
}

const METRICS: readonly MetricSpec[] = [
  {
    key: "dispatchP95Ms",
    column: "dispatch p95 (ms)",
    digits: 2,
    pattern: /dispatch p95=([\d.]+)ms/,
  },
  {
    key: "frameP95Ms",
    column: "frame p95 (ms)",
    digits: 2,
    pattern: /frame p95=([\d.]+)ms/,
  },
  {
    key: "buildsPerKey",
    column: "builds/key",
    digits: 2,
    pattern: /builds\/key=([\d.]+)/,
  },
  {
    key: "rangesPerKey",
    column: "ranges/key",
    digits: 1,
    pattern: /ranges\/key=([\d.]+)/,
  },
  {
    key: "docBytesPerKey",
    column: "docBytes/key",
    digits: 0,
    pattern: /docBytes\/key=([\d.]+)/,
  },
];

const emptyValues = (): Record<MetricKey, number> => ({
  dispatchP95Ms: 0,
  frameP95Ms: 0,
  buildsPerKey: 0,
  rangesPerKey: 0,
  docBytesPerKey: 0,
});

/** Find the summary stat row for one tier; other tables start with a variant. */
function findNote(report: string, tier: string, source: string): string {
  for (const line of report.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    if (cells[0] === tier) {
      const note = cells[cells.length - 1];
      if (note !== undefined) return note;
    }
  }
  throw new Error(`${source}: no summary stat row for tier ${tier}`);
}

/** Read one tier's five per-keystroke metrics from a harness stat row. */
export function parseTierValues(
  report: string,
  tier: string,
  source: string,
): Record<MetricKey, number> {
  const note = findNote(report, tier, source);
  const values = emptyValues();
  for (const spec of METRICS) {
    const match = spec.pattern.exec(note);
    if (!match) throw new Error(`${source}: ${tier} stat row has no ${spec.key}`);
    values[spec.key] = Number(match[1]);
  }
  return values;
}

/** The harness's own frame-budget verdict count, never a re-derived gate. */
export function parseExceededScenarios(report: string, source: string): number {
  const match = /(\d+)\s+scenario\(s\)\s+exceed\s+60fps\s+frame\s+budget/.exec(report);
  if (!match) throw new Error(`${source}: no harness frame-budget verdict`);
  return Number(match[1]);
}

interface Observation {
  report: string;
  sha256: string;
  values: Record<MetricKey, number>;
  exceededScenarios: number;
}

function readObservation(runDir: string, tier: string): Observation {
  const run = resolve(runDir);
  const report = join(run, ISOLATION_REPORT_FILE);
  if (!existsSync(report)) {
    throw new Error(`no ${ISOLATION_REPORT_FILE} in ${run}`);
  }
  const text = readFileSync(report, "utf8");
  return {
    report,
    sha256: createHash("sha256").update(text).digest("hex"),
    values: parseTierValues(text, tier, report),
    exceededScenarios: parseExceededScenarios(text, report),
  };
}

function rangeOf(
  observations: readonly Observation[],
  key: MetricKey,
): MetricRange {
  const values = observations.map((observation) => observation.values[key]);
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** All five metrics are costs: a lower probe range is an improvement. */
export function directionOf(baseline: MetricRange, probe: MetricRange): Direction {
  if (probe.max < baseline.min) return "improved";
  if (probe.min > baseline.max) return "worsened";
  if (probe.min === baseline.min && probe.max === baseline.max) return "unchanged";
  return "mixed";
}

export function resultOf(directions: readonly Direction[]): Result {
  const improved = directions.filter((d) => d === "improved").length;
  const worsened = directions.filter((d) => d === "worsened").length;
  if (improved > 0 && worsened > 0) return "trade";
  if (improved > 0 && worsened === 0) return "improvement";
  if (worsened > 0 && improved === 0) return "regression";
  return "inconclusive";
}

export interface ScorecardArgs {
  runs: readonly string[];
  baselineTier: string;
  probeTier: string;
  label: string;
}

/** Build a complete scorecard, or throw — an incomplete pair is never archived. */
export function buildScorecard(args: ScorecardArgs): Scorecard {
  const runs = args.runs.map((run) => resolve(run));
  if (runs.length < 2) {
    throw new Error("a paired scorecard needs at least two runs per side");
  }
  if (new Set(runs).size !== runs.length) {
    throw new Error("each run folder must be distinct; a repeated run is not a sample");
  }

  const baseline = runs.map((run) => readObservation(run, args.baselineTier));
  const probe = runs.map((run) => readObservation(run, args.probeTier));

  const metrics = emptyMetrics();
  const directions: Direction[] = [];
  for (const spec of METRICS) {
    const baselineRange = rangeOf(baseline, spec.key);
    const probeRange = rangeOf(probe, spec.key);
    const direction = directionOf(baselineRange, probeRange);
    metrics[spec.key] = { baseline: baselineRange, probe: probeRange, direction };
    directions.push(direction);
  }

  const exceededScenariosPerRun = baseline.map((o) => o.exceededScenarios);
  const stableGate = exceededScenariosPerRun.every(
    (count) => count === exceededScenariosPerRun[0],
  );

  return {
    version: 1,
    surface: "editor-isolation",
    label: args.label,
    baseline: { tier: args.baselineTier, runs },
    probe: { tier: args.probeTier, runs },
    observations: baseline.map((o) => ({ report: o.report, sha256: o.sha256 })),
    metrics,
    result: resultOf(directions),
    gate: {
      exceededScenariosPerRun,
      verdict: stableGate ? "unchanged" : "varied",
    },
    complete: true,
  };
}

function emptyMetrics(): Record<MetricKey, MetricScorecard> {
  return Object.fromEntries(
    METRICS.map(({ key }) => [
      key,
      { baseline: { min: 0, max: 0 }, probe: { min: 0, max: 0 }, direction: "mixed" },
    ]),
  ) as Record<MetricKey, MetricScorecard>;
}

const formatRange = (range: MetricRange, digits: number) =>
  `${range.min.toFixed(digits)}–${range.max.toFixed(digits)}`;

/** Human-readable face of the same artifact; no number is computed here. */
export function formatScorecardMd(scorecard: Scorecard): string {
  const lines = [
    `# Paired scorecard — ${scorecard.label}`,
    "",
    "- surface: editor-isolation",
    `- baseline tier: ${scorecard.baseline.tier}`,
    `- probe tier: ${scorecard.probe.tier}`,
    `- runs per side: ${scorecard.baseline.runs.length} (paired suite runs)`,
    `- result: ${scorecard.result}`,
    `- gate verdict: ${scorecard.gate.verdict} (harness reports ${scorecard.gate.exceededScenariosPerRun.join(", ")} scenario(s) over frame budget across runs; no gate edited)`,
    "",
    "| metric | baseline min–max | probe min–max | direction |",
    "| --- | --- | --- | --- |",
  ];
  for (const spec of METRICS) {
    const metric = scorecard.metrics[spec.key];
    lines.push(
      `| ${spec.column} | ${formatRange(metric.baseline, spec.digits)} | ${formatRange(metric.probe, spec.digits)} | ${metric.direction} |`,
    );
  }
  lines.push(
    "",
    "Report paths and sha256 bytes for every observation are in `scorecard.json`.",
    "",
  );
  return lines.join("\n");
}

/** Rebuild from the report bytes named in an artifact and compare the bytes. */
export function checkScorecard(path: string): void {
  const full = resolve(path);
  if (!existsSync(full)) throw new Error(`no scorecard at ${full}`);
  const stored = JSON.parse(readFileSync(full, "utf8")) as Scorecard;
  if (stored.version !== 1 || stored.complete !== true) {
    throw new Error(`${full} is not a complete scorecard`);
  }
  if (stored.baseline.runs.length < 2 || stored.probe.runs.length < 2) {
    throw new Error(`${full} has fewer than two runs on a side`);
  }
  for (const observation of stored.observations) {
    if (!existsSync(observation.report)) {
      throw new Error(`${full}: report missing at ${observation.report}`);
    }
    const sha256 = createHash("sha256")
      .update(readFileSync(observation.report))
      .digest("hex");
    if (sha256 !== observation.sha256) {
      throw new Error(`${full}: report bytes changed at ${observation.report}`);
    }
  }
  const rebuilt = buildScorecard({
    runs: stored.baseline.runs,
    baselineTier: stored.baseline.tier,
    probeTier: stored.probe.tier,
    label: stored.label,
  });
  if (JSON.stringify(rebuilt) !== JSON.stringify(stored)) {
    throw new Error(`${full} disagrees with the archived report bytes`);
  }
}

interface Cli {
  surface: "editor-isolation" | "document-preview";
  runs: string[];
  baselineTier: string;
  probeTier: string;
  label: string;
  out: string;
  check: string | null;
}

export interface DocumentPreviewPhaseStats {
  meanMs: number;
  p95Ms: number;
}

export interface DocumentPreviewScorecard {
  version: 1;
  surface: "document-preview";
  label: string;
  runs: string[];
  observations: { report: string; sha256: string }[];
  tiers: Record<string, Record<string, DocumentPreviewPhaseStats>>;
}

function parseDocumentPreviewReport(
  reportPath: string,
): Record<string, Record<string, DocumentPreviewPhaseStats>> {
  const text = readFileSync(reportPath, "utf8");
  const tiers: Record<string, Record<string, DocumentPreviewPhaseStats>> = {};
  let currentTier: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const tierMatch = /^#{2,3}\s+(?:Tier:\s*)?([a-z0-9_-]+)/i.exec(line.trim());
    if (tierMatch?.[1]) {
      currentTier = tierMatch[1];
      tiers[currentTier] ??= {};
      continue;
    }
    if (!currentTier) continue;
    const phaseMatch =
      /\b(open-cold|open-warm|scroll-sweep-forward|scroll-sweep-backward|search-switch-cached|search-switch-uncached)\b.*?([\d.]+)\s*ms.*?([\d.]+)\s*ms/i.exec(
        line,
      );
    if (phaseMatch?.[1] && phaseMatch[2] && phaseMatch[3]) {
      tiers[currentTier][phaseMatch[1]] = {
        meanMs: Number(phaseMatch[2]),
        p95Ms: Number(phaseMatch[3]),
      };
    }
  }
  return tiers;
}

export function buildDocumentPreviewScorecard(opts: {
  runs: string[];
  label: string;
}): DocumentPreviewScorecard {
  if (opts.runs.length === 0) {
    throw new Error("at least one --run folder is required");
  }
  const observations: { report: string; sha256: string }[] = [];
  const acc: Record<string, Record<string, { mean: number[]; p95: number[] }>> = {};
  for (const runDir of opts.runs) {
    const reportPath = resolve(runDir, "basalt-reports", "bench-document-preview.md");
    const bytes = readFileSync(reportPath);
    observations.push({
      report: reportPath,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
    const parsed = parseDocumentPreviewReport(reportPath);
    for (const [tier, phases] of Object.entries(parsed)) {
      acc[tier] ??= {};
      for (const [phase, stats] of Object.entries(phases)) {
        acc[tier][phase] ??= { mean: [], p95: [] };
        acc[tier][phase].mean.push(stats.meanMs);
        acc[tier][phase].p95.push(stats.p95Ms);
      }
    }
  }
  const tiers: Record<string, Record<string, DocumentPreviewPhaseStats>> = {};
  for (const [tier, phases] of Object.entries(acc)) {
    tiers[tier] = {};
    for (const [phase, vals] of Object.entries(phases)) {
      const avg = (xs: number[]) =>
        Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100;
      tiers[tier][phase] = { meanMs: avg(vals.mean), p95Ms: avg(vals.p95) };
    }
  }
  return {
    version: 1,
    surface: "document-preview",
    label: opts.label,
    runs: opts.runs,
    observations,
    tiers,
  };
}

export function formatDocumentPreviewScorecardMd(sc: DocumentPreviewScorecard): string {
  const lines = [
    `# Scorecard: ${sc.label}`,
    "",
    `- surface: document-preview`,
    `- runs: ${sc.runs.length}`,
    "",
    "| Tier | Phase | Mean (ms) | P95 (ms) |",
    "| --- | --- | ---: | ---: |",
  ];
  for (const [tier, phases] of Object.entries(sc.tiers)) {
    for (const [phase, stats] of Object.entries(phases)) {
      lines.push(
        `| ${tier} | ${phase} | ${stats.meanMs.toFixed(2)} | ${stats.p95Ms.toFixed(2)} |`,
      );
    }
  }
  lines.push("");
  return lines.join("\n");
}

function parseCli(argv: string[]): Cli {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const runs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--run") {
      const value = argv[i + 1];
      if (!value) throw new Error("--run needs a folder");
      runs.push(value);
      i++;
    }
  }
  const label = (get("label") ?? "falsification-probe").replace(/[^a-z0-9_.-]+/gi, "-");
  const surfaceRaw = get("surface") ?? "editor-isolation";
  if (surfaceRaw !== "editor-isolation" && surfaceRaw !== "document-preview") {
    throw new Error(`unknown --surface: ${surfaceRaw}`);
  }
  return {
    surface: surfaceRaw,
    runs,
    baselineTier: get("baseline-tier") ?? "",
    probeTier: get("probe-tier") ?? "",
    label,
    out: resolve(get("out") ?? "target/scorecard"),
    check: get("check") ?? null,
  };
}

if (import.meta.main) {
  try {
    const cli = parseCli(process.argv.slice(2));
    if (cli.check) {
      checkScorecard(cli.check);
      console.log(`[scorecard] ${cli.check} matches the archived report bytes`);
    } else if (cli.surface === "document-preview") {
      const scorecard = buildDocumentPreviewScorecard({
        runs: cli.runs,
        label: cli.label,
      });
      mkdirSync(cli.out, { recursive: true });
      writeFileSync(join(cli.out, "scorecard.json"), `${JSON.stringify(scorecard, null, 2)}\n`);
      writeFileSync(join(cli.out, "scorecard.md"), formatDocumentPreviewScorecardMd(scorecard));
      console.log(`[scorecard] document-preview: ${join(cli.out, "scorecard.json")}`);
    } else {
      if (!cli.baselineTier || !cli.probeTier) {
        throw new Error("--baseline-tier and --probe-tier are required");
      }
      const scorecard = buildScorecard(cli);
      mkdirSync(cli.out, { recursive: true });
      writeFileSync(join(cli.out, "scorecard.json"), `${JSON.stringify(scorecard, null, 2)}\n`);
      writeFileSync(join(cli.out, "scorecard.md"), formatScorecardMd(scorecard));
      console.log(`[scorecard] ${scorecard.result}: ${join(cli.out, "scorecard.json")}`);
    }
  } catch (err) {
    console.error(`[scorecard] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
