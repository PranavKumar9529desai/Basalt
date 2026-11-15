/**
 * One measured window per surface/action, printed as a markdown table.
 *
 * The Phase 1–4 sweep: every row is the same probe (`frame_probe`) with the
 * budget that row must meet, so a phase note is a copy of this output instead
 * of a hand-typed table. Bench build + 25k fixture only; dev numbers are noise.
 *
 *   bun run agent:run scripts/agent/scenarios/surface-sweep.ts
 *   bun run agent:run scripts/agent/scenarios/surface-sweep.ts --only inline-title
 */
import { arg } from "../args";
import { report } from "../checks";
import { session } from "../session";

interface Step {
  action: string;
  commits: number | null;
  syncCommits: number | null;
  rowCount: number | null;
  listScrollTop: number | null;
}

interface FramePayload {
  surface: string;
  action: string;
  frames: number;
  p50: number;
  p95: number;
  max: number;
  long20: number;
  LayoutCount: number;
  LayoutDurationMs: number;
  RecalcStyleDurationMs: number;
  ScriptDurationMs: number;
  invokeCount: number;
  invokes: { name: string; ms: number }[];
  steps: Step[];
}

/** `typing` needs frames; `open`/`mount` read open latency; `scroll`/`drag` are
 *  layout counts; `theme` allows two long frames (cascade + editor rebuild). */
type Kind = "typing" | "open" | "scroll" | "drag" | "theme";

interface Row {
  id: string;
  surface: string;
  action: string;
  ms: number;
  kind: Kind;
  budgetMs?: number;
}

const ROWS: Row[] = [
  { id: "A1 open", surface: "palette", action: "open", ms: 1200, kind: "open", budgetMs: 50 },
  { id: "A1 typing", surface: "palette", action: "type", ms: 1500, kind: "typing" },
  { id: "A2 open", surface: "switcher", action: "open", ms: 1200, kind: "open", budgetMs: 30 },
  { id: "A2 typing", surface: "switcher", action: "type", ms: 1500, kind: "typing" },
  { id: "A3 open", surface: "search", action: "open", ms: 1200, kind: "open", budgetMs: 50 },
  { id: "A3 typing", surface: "search", action: "type", ms: 1500, kind: "typing" },
  { id: "A4 open", surface: "search-view", action: "open", ms: 1200, kind: "open", budgetMs: 50 },
  { id: "A4 typing", surface: "search-view", action: "type", ms: 1500, kind: "typing" },
  { id: "A5 open", surface: "settings", action: "open", ms: 1200, kind: "open", budgetMs: 50 },
  { id: "A5 typing", surface: "settings", action: "type", ms: 1500, kind: "typing" },
  { id: "A7 open", surface: "inline-title", action: "open", ms: 1200, kind: "open", budgetMs: 50 },
  { id: "A7 typing", surface: "inline-title", action: "type", ms: 1500, kind: "typing" },
  { id: "C1 drag", surface: "sash", action: "drag:20:6", ms: 2000, kind: "drag" },
  { id: "D1 scroll", surface: "file-tree", action: "scroll:1200", ms: 3000, kind: "scroll" },
  { id: "E1 theme", surface: "theme", action: "theme:light", ms: 1500, kind: "theme" },
  { id: "E1 theme", surface: "theme", action: "theme:dark", ms: 1500, kind: "theme" },
];

function verdict(row: Row, run: FramePayload): string {
  switch (row.kind) {
    case "open": {
      const budget = row.budgetMs ?? 50;
      return run.p95 <= budget ? `within ${budget}ms` : `OVER ${budget}ms`;
    }
    case "typing":
      // A 60 Hz frame quantises to 16.7 ms; a lone 17–18 ms sample is vsync
      // jitter, not a dropped frame. The signature is a frame over the budget.
      return run.long20 === 0
        ? "within (0 long frames)"
        : `OVER (${run.long20} long frames, p95 ${run.p95})`;
    case "scroll":
      return run.long20 === 0 ? "within (0 long frames)" : `OVER (${run.long20} long frames)`;
    case "drag": {
      const perMove = run.steps.length > 0 ? run.LayoutCount / run.steps.length : 0;
      return run.long20 === 0 && perMove <= 1.05
        ? `within (${perMove.toFixed(2)} layouts/move)`
        : `OVER (${run.long20} long frames, ${perMove.toFixed(2)} layouts/move)`;
    }
    case "theme":
      return run.long20 <= 2 ? `within (${run.long20} long frames)` : `OVER (${run.long20} long frames)`;
  }
}

const only = arg("only");
const api = await session();
const started = Date.now();
const over: string[] = [];

console.log("| step | surface | action | frames | p50 | p95 | max | >20ms | layouts | style ms | script ms | invokes | row count | verdict |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");

// A surface's rows run back-to-back: the `open` row must not be charged to the
// `type` row, and reopening inside the type window would measure the mount.
const groups = new Map<string, Row[]>();
for (const row of ROWS) {
  if (only && !row.id.toLowerCase().includes(only.toLowerCase())) continue;
  const group = groups.get(row.surface) ?? [];
  group.push(row);
  groups.set(row.surface, group);
}

for (const [surface, rows] of groups) {
  try {
    for (const row of rows) {
      const run = await api.call<FramePayload>("frame_probe", {
        surface: row.surface,
        action: row.action,
        ms: row.ms,
      });
      const seen = run.steps.find((step) => step.rowCount !== null && step.rowCount > 0);
      const count = seen?.rowCount ?? run.steps[0]?.rowCount ?? 0;
      const result = verdict(row, run);
      if (result.startsWith("OVER")) over.push(`${row.id} (${row.surface})`);
      console.log(
        `| ${row.id} | ${row.surface} | ${row.action} | ${run.frames} | ${run.p50} | ${run.p95} | ${run.max} | ${run.long20} | ${run.LayoutCount} | ${run.RecalcStyleDurationMs} | ${run.ScriptDurationMs} | ${run.invokeCount} | ${count} | ${result} |`,
      );
      if (run.invokes.length > 0) {
        console.log(`  ipc: ${run.invokes.map((call) => `${call.name} ${call.ms}ms`).join(", ")}`);
      }
    }
  } finally {
    // A sweep starts each surface closed; `close` is idempotent for a surface
    // with no input (file-tree, sash, theme), so it is safe for every group.
    await api.tryCall("frame_probe", { surface, action: "close", ms: 400 });
  }
}

if (over.length > 0) {
  console.error(`\nover budget: ${over.join("; ")}`);
  process.exitCode = 1;
}
process.exitCode = report("perf.surface-sweep", Date.now() - started) || process.exitCode || 0;
