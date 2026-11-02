/**
 * Report formatting for frontend benchmarks — every driver writes the same
 * markdown shape so reports are comparable and `dev:bench:all` can fold them
 * into one summary. Pure, no host I/O (writing happens in the app layer).
 */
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

/** One 60 Hz frame in ms. */
export const FRAME_BUDGET_MS = 16.67;

/** Rows under this sample count cannot support a p95 — the percentile IS the
 *  max. They are reported, never used for a verdict. */
export const MIN_PERCENTILE_N = 3;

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
    "- commitP50 = React render+commit only (flushSync), pre-effects",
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
  return [...reportHead(`${name} — benchmark`, notes), table(rows), ""].join(
    "\n",
  );
}

/** Combined report for `dev:bench:all` (benchmarks-summary.md). */
export function formatBenchmarkSummary(sections: BenchmarkSection[]): string {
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
      .filter((r) => !r.failed && !r.contaminated && r.n < MIN_PERCENTILE_N)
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
    // would flag every surface as over budget. Surfaces with only mounts
    // fall back to their worst row, unflagged.
    const measured = s.rows.filter(
      (r) => !r.failed && !r.contaminated && r.n >= MIN_PERCENTILE_N,
    );
    const interactions = measured.filter((r) => r.kind === "interaction");
    const worst = [...(interactions.length > 0 ? interactions : measured)].sort(
      (a, b) => b.p95Ms - a.p95Ms,
    )[0];
    // A failed row is never a pass, and never silently absent: it outranks the
    // worst-latency verdict for that surface.
    const failed = s.rows.filter((r) => r.failed);
    if (failed.length > 0) {
      return `| ${s.id} | ⛔ FAILED: ${failed.map((r) => r.phase).join(", ")} |`;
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
