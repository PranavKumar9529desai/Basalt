/**
 * Report formatting for frontend benchmarks — every driver writes the same
 * markdown shape so reports are comparable and `dev:bench:all` can fold them
 * into one summary. Pure, no Tauri (writing happens in the app layer).
 */
import type { StatRow } from "./harness";

/** One surface's run, for the combined summary. */
export interface BenchmarkSection {
  id: string;
  name: string;
  rows: StatRow[];
  notes?: string[];
}

function cells(row: StatRow): string[] {
  const cells_: string[] = [];
  if (row.tier !== undefined) cells_.push(row.tier);
  cells_.push(row.phase);
  if (row.commitP50Ms !== undefined) cells_.push(row.commitP50Ms.toFixed(2));
  cells_.push(
    String(row.n),
    row.meanMs.toFixed(2),
    row.p50Ms.toFixed(2),
    row.p95Ms.toFixed(2),
    row.maxMs.toFixed(2),
  );
  if (row.note !== undefined) cells_.push(row.note);
  return cells_;
}

function table(rows: StatRow[]): string {
  const hasTier = rows.some((r) => r.tier !== undefined);
  const hasCommit = rows.some((r) => r.commitP50Ms !== undefined);
  const hasNote = rows.some((r) => r.note !== undefined);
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
    ...rows.map((r) => `| ${cells(r).join(" | ")} |`),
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
  const verdict = sections.map((s) => {
    // Verdicts judge INTERACTION phases against the 16.67ms frame budget;
    // cold-open mounts have their own targets (e.g. note-open <150ms) and
    // would flag every surface as over budget. Surfaces with only mounts
    // fall back to their worst row, unflagged.
    const interactions = s.rows.filter((r) => r.kind === "interaction");
    const worst = [...(interactions.length > 0 ? interactions : s.rows)].sort(
      (a, b) => b.p95Ms - a.p95Ms,
    )[0];
    if (!worst) return `| ${s.id} | no rows |`;
    const flag =
      (worst.kind ?? "interaction") === "interaction" && worst.p95Ms > 16.67
        ? " ⚠ over budget"
        : "";
    return `| ${s.id} | ${worst.phase} → ${worst.p95Ms.toFixed(2)}ms${flag} |`;
  });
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
    "",
    ...body,
    "",
  ].join("\n");
}
