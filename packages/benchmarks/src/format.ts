/**
 * Report formatting for frontend benchmarks — every driver writes the same
 * markdown shape so reports are comparable and `dev:bench:all` can fold them
 * into one summary. Pure, no host I/O (writing happens in the app layer).
 */
import { formatLoafSummary, type LoafSummary } from "./loaf";
import type { StatRow } from "./harness";

/** One surface's run, for the combined summary. */
export interface BenchmarkSection {
  id: string;
  name: string;
  rows: StatRow[];
  notes?: string[];
}

/** Note prefix a surface run carries when its numbers were taken with an
 *  unhealthy frame cadence (backgrounded/occluded window, host contention).
 *  Such a run measures the host, not the app, and the summary must say so. */
export const CONTAMINATED_PREFIX = "CONTAMINATED: frame cadence ";

/** Machine-readable sibling written as `benchmarks-latest.json`. */
export const BENCHMARK_SNAPSHOT_FILE = "benchmarks-latest.json";

/** One 60 Hz frame in ms. */
const FRAME_BUDGET_MS = 16.67;

/** Cold-open target used when a mount declares no explicit budget. */
const MOUNT_REFERENCE_BUDGET_MS = 150;

/** Rows under this sample count cannot support a p95 — the percentile IS the
 *  max. Intentional point rows are judged on their own instead. */
const MIN_PERCENTILE_N = 3;

/** Nearest rank selects the last sample: p95 is the raw max, not a tail. */
function nearestRankReachesMax(n: number, p: number): boolean {
  return n > 0 && Math.ceil(p * n) >= n;
}

function isPoint(row: StatRow): boolean {
  return row.kind === "point" || (row.n === 1 && row.kind === undefined);
}

function isVerdictRow(row: StatRow): boolean {
  return (
    !row.failed && !row.contaminated && (isPoint(row) || row.n >= MIN_PERCENTILE_N)
  );
}

/** One row's cells, in the table's column shape.
 *
 *  Optional columns are table-wide (`hasTier`/`hasCommit`/`hasNote`), so a row
 *  that lacks one MUST still emit an empty cell for it. Emitting a shorter
 *  array instead shifted every following value one column left — an async
 *  row's `n` landed under `commitP50` and its paint figure under `n`. */
function cells(
  row: StatRow,
  shape: { tier: boolean; commit: boolean; note: boolean },
): string[] {
  const cells_: string[] = [];
  if (shape.tier) cells_.push(row.tier ?? "");
  cells_.push(row.phase);
  if (shape.commit) cells_.push(row.commitP50Ms?.toFixed(2) ?? "");
  cells_.push(
    String(row.n),
    row.meanMs.toFixed(2),
    row.p50Ms.toFixed(2),
    row.p95Ms.toFixed(2),
    row.maxMs.toFixed(2),
  );
  if (shape.note) cells_.push(row.note ?? "");
  return cells_;
}

function table(rows: StatRow[]): string {
  const hasTier = rows.some((r) => r.tier !== undefined);
  const hasCommit = rows.some((r) => r.commitP50Ms !== undefined);
  const hasNote = rows.some((r) => r.note !== undefined);
  const shape = { tier: hasTier, commit: hasCommit, note: hasNote };
  const header = [
    ...(hasTier ? ["tier"] : []),
    "phase",
    ...(hasCommit ? ["commitP50"] : []),
    "n",
    "mean",
    "p50",
    "p95",
    "max",
    ...(hasNote ? ["note"] : []),
  ];
  const rule = header.map(() => "---").join("|");
  return [
    `| ${header.join(" | ")} |`,
    `| ${rule} |`,
    ...rows.map((r) => `| ${cells(r, shape).join(" | ")} |`),
  ].join("\n");
}

function reportHead(title: string, notes: string[]): string[] {
  return [
    `# ${title}`,
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    "- frame budget: 16.67ms — p95 (paint) is the number to watch",
    "- paint = interaction dispatch until the next painted frame",
    "- commitP50 = synchronous interaction commit only, before deferred effects",
    ...notes.map((n) => `- ${n}`),
    "",
  ];
}

/** One driver's report file (bench-<id>.md). */
export function formatBenchmarkReport(
  name: string,
  rows: StatRow[],
  notes: string[] = [],
): string {
  const failed = rows.filter((r) => r.failed);
  const head = reportHead(`${name} — benchmark`, notes);
  if (failed.length === 0) {
    return [...head, table(rows), ""].join("\n");
  }
  return [
    ...head,
    "## ⛔ FAILED — no measurement for these phases",
    "",
    "| phase | error |",
    "|---|---|",
    ...failed.map((r) => `| ${r.phase} | ${r.note ?? "failed"} |`),
    "",
    table(rows),
    "",
  ].join("\n");
}

/** A ranked finding in the Top Bottlenecks section and JSON snapshot. */
export interface BottleneckFinding {
  surface: string;
  tier?: string;
  phase: string;
  kind: "interaction" | "mount";
  /** Raw p95 — never rounded, clamped, or filtered in the data model. */
  p95Ms: number;
  budgetMs: number;
  /** p95 / budget; higher is worse. */
  severity: number;
  commitP50Ms?: number;
  loafSummary?: LoafSummary;
  /** Signed change against the previous snapshot; absent for new phases. */
  deltaMs?: number;
  /** Sample count behind the row, so a collapsed percentile stays visible. */
  n?: number;
  /** Raw maximum sample; unchanged even when the basis is the median. */
  maxMs?: number;
  /** What severity was computed from. `median` marks a collapsed p95. */
  basis?: "p95" | "median";
  /** The statistic behind `severity` — kept visible beside the raw p95. */
  basisMs?: number;
}

/** Machine-readable summary snapshot for delta tracking across runs. */
export interface BenchmarkSummarySnapshot {
  version: 1;
  generatedAt: string;
  bottlenecks: BottleneckFinding[];
  sections: BenchmarkSection[];
}

export interface SnapshotOptions {
  previous?: BenchmarkSummarySnapshot;
  generatedAt?: string;
}

function budgetFor(row: StatRow): number {
  if (row.kind === "mount") return row.budgetMs ?? MOUNT_REFERENCE_BUDGET_MS;
  return row.budgetMs ?? FRAME_BUDGET_MS * 2;
}

function findingKey(finding: {
  surface: string;
  tier?: string;
  phase: string;
}): string {
  return [finding.surface, finding.tier, finding.phase]
    .filter((part): part is string => Boolean(part))
    .join("::");
}

/** Rank over-budget interactions and slow mounts by severity. Point rows,
 *  failures, and contaminated rows are reported elsewhere, not ranked here. */
export function buildBottlenecks(
  sections: BenchmarkSection[],
  previous?: BenchmarkSummarySnapshot,
): BottleneckFinding[] {
  const before = new Map(
    (previous?.bottlenecks ?? []).map((f) => [findingKey(f), f]),
  );
  const findings: BottleneckFinding[] = [];
  for (const section of sections) {
    for (const row of section.rows) {
      if (row.failed || row.contaminated || isPoint(row)) continue;
      if (row.kind !== "mount" && row.kind !== "interaction") continue;
      const budgetMs = budgetFor(row);
      if (row.p95Ms <= budgetMs) continue;
      // At small n, nearest rank makes p95 the single worst sample. Ranking on
      // that number promotes one pathological stroke to a statistical tail;
      // rank on the repeatable median instead and keep p95 + max visible.
      const collapsed =
        nearestRankReachesMax(row.n, 0.95) && row.p95Ms === row.maxMs;
      const basisMs = collapsed ? row.p50Ms : row.p95Ms;
      const key = findingKey({
        surface: section.id,
        tier: row.tier,
        phase: row.phase,
      });
      // Older snapshots had no tier on a finding; fall back to surface+phase
      // so a delta survives a schema addition.
      const prior = before.get(key) ?? before.get(`${section.id}::${row.phase}`);
      findings.push({
        surface: section.id,
        ...(row.tier !== undefined ? { tier: row.tier } : {}),
        phase: row.phase,
        kind: row.kind,
        p95Ms: row.p95Ms,
        budgetMs,
        severity: basisMs / budgetMs,
        n: row.n,
        maxMs: row.maxMs,
        basis: collapsed ? "median" : "p95",
        basisMs,
        ...(row.commitP50Ms !== undefined
          ? { commitP50Ms: row.commitP50Ms }
          : {}),
        ...(row.loafSummary ? { loafSummary: row.loafSummary } : {}),
        ...(prior ? { deltaMs: row.p95Ms - prior.p95Ms } : {}),
      });
    }
  }
  return findings.sort(
    (a, b) => b.severity - a.severity || b.p95Ms - a.p95Ms,
  );
}

/** Build the JSON payload written as `benchmarks-latest.json`. Raw rows are
 *  copied by value; the caller's sections are left untouched. */
export function buildSummarySnapshot(
  sections: BenchmarkSection[],
  options: SnapshotOptions = {},
): BenchmarkSummarySnapshot {
  return {
    version: 1,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    bottlenecks: buildBottlenecks(sections, options.previous),
    sections: sections.map((section) => ({
      id: section.id,
      name: section.name,
      rows: section.rows.map((row) => ({ ...row })),
      ...(section.notes ? { notes: [...section.notes] } : {}),
    })),
  };
}

/** Serialize a snapshot with stable key order and a trailing newline. */
export function formatSummarySnapshot(
  snapshot: BenchmarkSummarySnapshot,
): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

/** Aliases named after the emitted artifact. */
export const buildBenchmarkSnapshot = buildSummarySnapshot;
export const formatBenchmarkSnapshot = formatSummarySnapshot;

function deltaCell(finding: BottleneckFinding): string {
  if (finding.deltaMs === undefined) return "new";
  const sign = finding.deltaMs > 0 ? "+" : "";
  return `${sign}${finding.deltaMs.toFixed(2)}ms`;
}

/** The ranked section prepended to the combined summary. */
export function formatTopBottlenecks(
  findings: BottleneckFinding[],
): string {
  if (findings.length === 0) {
    return [
      "## 🔥 Top Bottlenecks",
      "",
      "No over-budget interactions or slow mounts in this run.",
    ].join("\n");
  }
  return [
    "## 🔥 Top Bottlenecks",
    "",
    "Ranked by severity (median / budget where p95 is the max sample, else p95 / budget); delta compares with the previous snapshot.",
    "",
    "| # | surface | phase | p95 | budget | severity | commit | LoAF attribution | Δ prev | n | raw max | severity basis | note |",
    "| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | --- | --- |",
    ...findings.map((f, index) =>
      [
        "",
        index + 1,
        f.surface,
        f.phase,
        `${f.p95Ms.toFixed(2)}ms`,
        `${f.budgetMs.toFixed(0)}ms`,
        `${f.severity.toFixed(2)}×`,
        f.commitP50Ms === undefined ? "-" : f.commitP50Ms.toFixed(2),
        formatLoafSummary(f.loafSummary),
        deltaCell(f),
        f.n ?? "?",
        f.maxMs?.toFixed(2) ?? "?",
        f.basis === "median"
          ? `median ${f.basisMs?.toFixed(2) ?? "?"}ms`
          : "p95",
        f.basis === "median"
          ? `p95 = max (nearest-rank at n=${f.n}); raw max = ${f.maxMs?.toFixed(2) ?? "?"}ms`
          : "",
        "",
      ].join(" | "),
    ),
  ].join("\n");
}

export interface BenchmarkSummaryOptions extends SnapshotOptions {
  /** Precomputed snapshot; one is built from `sections` when absent. */
  snapshot?: BenchmarkSummarySnapshot;
}

/** A previous snapshot may be passed directly or as `options.previous`. */
export type BenchmarkSummaryInput =
  | BenchmarkSummaryOptions
  | BenchmarkSummarySnapshot;

function isSnapshot(value: BenchmarkSummaryInput): value is BenchmarkSummarySnapshot {
  return "version" in value && "bottlenecks" in value;
}

/** Combined report for `dev:bench:all` (benchmarks-summary.md). */
export function formatBenchmarkSummary(
  sections: BenchmarkSection[],
  input: BenchmarkSummaryInput = {},
): string {
  const options: BenchmarkSummaryOptions = isSnapshot(input)
    ? { previous: input }
    : input;
  const snapshot =
    options.snapshot ??
    buildSummarySnapshot(sections, {
      ...(options.previous ? { previous: options.previous } : {}),
      ...(options.generatedAt ? { generatedAt: options.generatedAt } : {}),
    });
  const body: string[] = [];
  for (const s of sections) {
    body.push(`## ${s.name} (\`${s.id}\`)`, "", table(s.rows), "");
  }
  const failures = sections.flatMap((s) =>
    s.rows
      .filter((r) => r.failed)
      .map((r) => `| ${s.id} | ${r.phase} | ${r.note ?? "failed"} |`),
  );
  const contaminatedRows = sections.flatMap((s) =>
    s.rows
      .filter((r) => r.contaminated)
      .map((r) => `| ${s.id} | ${r.phase} | ${r.p95Ms.toFixed(2)}ms — host, not app |`),
  );
  const lowConfidence = sections.flatMap((s) =>
    s.rows
      .filter((r) => !r.failed && !r.contaminated && !isPoint(r) && r.n < MIN_PERCENTILE_N)
      .map(
        (r) =>
          `| ${s.id} | ${r.phase} | ${r.n} | ${r.p95Ms.toFixed(2)}ms is a single sample |`,
      ),
  );
  const contaminated = sections.filter((s) =>
    s.notes?.some((n) => n.startsWith(CONTAMINATED_PREFIX)),
  );
  const verdict = sections.map((s) => {
    // Verdicts judge INTERACTION phases against their budget (default 16.67ms
    // frame budget; phases may declare their own, e.g. a 10-tap storm).
    // Cold-open mounts have their own targets (e.g. note-open <150ms) and
    // would flag every surface as over budget. Intentional point rows (boot
    // TTI, convergence settle) are judged directly at n = 1.
    const measured = s.rows.filter(isVerdictRow);
    const interactions = measured.filter((r) => (r.kind ?? "interaction") === "interaction");
    const points = measured.filter(isPoint);
    const pool = interactions.length > 0 ? interactions : points.length > 0 ? points : measured;
    const worst = [...pool].sort((a, b) => b.p95Ms - a.p95Ms)[0];
    // A failed row is never a pass, and never silently absent: it outranks the
    // worst-latency verdict for that surface, with its exact error message.
    const failed = s.rows.filter((r) => r.failed);
    if (failed.length > 0) {
      const detail = failed.map((r) => r.note ?? "failed").join("; ");
      return `| ${s.id} | ⛔ FAILED: ${failed
        .map((r) => r.phase)
        .join(", ")} — ${detail} |`;
    }
    if (!worst) return `| ${s.id} | no rows |`;
    // Paint metrics have a one-frame floor (dispatch → next painted frame), so
    // a p95 that sits at ~16.7ms means "inside one frame", not "over budget".
    // The default yardstick is therefore two frames; phases with a stricter
    // product target declare budgetMs themselves.
    const budget = worst.budgetMs ?? FRAME_BUDGET_MS * 2;
    const flag =
      (worst.kind ?? "interaction") === "interaction" && worst.p95Ms > budget
        ? ` ⚠ over budget (${budget.toFixed(0)}ms)`
        : "";
    return `| ${s.id} | ${worst.phase} → ${worst.p95Ms.toFixed(2)}ms${flag} |`;
  });
  const envAlarm =
    contaminated.length > 0
      ? [
          "",
          "## ⚠ CONTAMINATED RUN",
          "",
          "Frame cadence was unhealthy when these surfaces ran, so their numbers",
          "measure the host, not the app. Re-run with the window focused and idle",
          "host load before recording anything:",
          "",
          "| surface | frame median |",
          "|---|---|",
          ...contaminated.map((s) => {
            const note = s.notes?.find((n) => n.startsWith(CONTAMINATED_PREFIX));
            return `| ${s.id} | ${note?.slice(CONTAMINATED_PREFIX.length) ?? "?"} |`;
          }),
        ].join("\n")
      : "";
  return [
    "# Basalt Benchmarks — combined summary",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    "",
    formatTopBottlenecks(snapshot.bottlenecks),
    "",
    "## Worst p95 per surface",
    "",
    "| surface | phase → p95 |",
    "|---|---|",
    ...verdict,
    ...(failures.length > 0
      ? [
          "",
          "## ⛔ Failed phases (no measurement — fix before recording)",
          "",
          "| surface | phase | error |",
          "|---|---|---|",
          ...failures,
        ]
      : []),
    ...(contaminatedRows.length > 0
      ? [
          "",
          "## ⚠ Contaminated rows (frame cadence unhealthy — excluded from verdicts)",
          "",
          "| surface | phase | measured |",
          "|---|---|---|",
          ...contaminatedRows,
        ]
      : []),
    ...(lowConfidence.length > 0
      ? [
          "",
          "## ⚠ Low-confidence rows (n < 3 — p95 is just the max, excluded from verdicts)",
          "",
          "| surface | phase | n | note |",
          "|---|---|---|---|",
          ...lowConfidence,
        ]
      : []),
    envAlarm,
    "",
    ...body,
    "",
  ].join("\n");
}
