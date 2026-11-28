/**
 * Typing-surface baseline: one `frame_probe` window per surface and action.
 *
 * Run it against a bench build (`bun run build:debug:quick:bench`) on the 25k
 * fixture; dev-server numbers are inflated and not quotable. Prints a markdown
 * table, one row per surface/action, with the four typing-flash signatures the
 * probes resolve (row shift, list width, input identity, commits per step).
 *
 *   bun run agent:run scripts/agent/scenarios/typing-baseline.ts
 *   bun run agent:run scripts/agent/scenarios/typing-baseline.ts \
 *     --out /tmp/typing-now.json --baseline /tmp/typing-before.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { arg } from "../args";
import { check, report } from "../checks";
import { session } from "../session";

interface ProbeStep {
  action: string;
  ms: number;
  commits: number | null;
  mounts: number | null;
  inputId: number | null;
  listClientWidth: number | null;
  rowTops: number[];
  syncRowTops: number[];
  syncListClientWidth: number | null;
  syncCommits: number | null;
  syncInputId: number | null;
  valueLength: number | null;
  listTop: number | null;
  listScrollTop: number | null;
  activeAnimations: number;
  rowAnimations: number[];
}

interface ReflowFrame {
  t: number;
  rows: { key: string; x: number; y: number; animations: number }[];
  activeAnimations: number;
}

/** Sub-pixel rect jitter is not a row shift; a whole pixel is. */
function shifted(before: number[], after: number[]): boolean {
  if (before.length !== after.length) return true;
  return before.some((top, index) => Math.abs(top - after[index]!) >= 1);
}

interface FramePayload {
  surface: string;
  action: string;
  frames: number;
  p50: number;
  p95: number;
  max: number;
  long20: number;
  long33: number;
  LayoutCount: number;
  LayoutDurationMs: number;
  RecalcStyleCount: number;
  RecalcStyleDurationMs: number;
  ScriptDurationMs: number;
  invokeCount: number;
  steps: ProbeStep[];
  inputIds: number[];
  reflowTrace: ReflowFrame[];
  react: { commits: number; mounts: number; names: { name: string; commits: number }[] } | null;
}

/** The sampler watches at most four rows, so one beat can own at most four animations. */
const MAX_REFLOW_ROWS = 4;

interface Plan {
  surface: string;
  /** Whether the surface stays open between rows (dock view) or closes. */
  modal: boolean;
}

const PLAN: Plan[] = [
  { surface: "palette", modal: true },
  { surface: "switcher", modal: true },
  { surface: "search", modal: true },
  { surface: "search-view", modal: false },
  { surface: "settings", modal: true },
];

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");
await api.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });

function shifts(run: FramePayload): {
  width: string;
  rows: string;
  input: string;
  doubleCommit: string;
  listMove: string;
  animPeak: number;
  animEnd: number;
} {
  const widths = new Set(
    run.steps.map((step) => step.syncListClientWidth).filter((w) => w !== null),
  );
  let rowsMoved = false;
  let previous: number[] | null = null;
  let listMove = 0;
  let previousTop: number | null = null;
  for (const step of run.steps) {
    if (shifted(step.syncRowTops, step.rowTops)) rowsMoved = true;
    if (previous && shifted(previous, step.syncRowTops)) rowsMoved = true;
    previous = step.syncRowTops;
    if (previousTop !== null && step.listTop !== null) {
      listMove = Math.max(listMove, Math.abs(step.listTop - previousTop));
    }
    if (step.listTop !== null) previousTop = step.listTop;
  }
  // A second commit inside the same frame is React re-rendering twice for one
  // input event; a commit that lands a frame later is async data.
  const doubleCommit = run.steps.some((step) => (step.syncCommits ?? 0) > 1);
  return {
    width:
      widths.size > 1
        ? `${Math.min(...[...widths] as number[])}→${Math.max(...[...widths] as number[])}`
        : "no",
    rows: rowsMoved ? "moved" : "stable",
    input: run.inputIds.length > 1 ? `swapped×${run.inputIds.length}` : "stable",
    doubleCommit: doubleCommit ? "yes" : "no",
    listMove: listMove > 0 ? `${listMove.toFixed(1)}px` : "0",
    // The bounded trace is one animation per sampled row; the step counter
    // covers every visible row in the beat, so it is not a queueing signal.
    animPeak: Math.max(0, ...run.reflowTrace.map((frame) => frame.activeAnimations)),
    animEnd: run.reflowTrace.at(-1)?.activeAnimations ?? 0,
  };
}

async function probe(surface: string, action: string, ms = 900): Promise<FramePayload> {
  return api.call<FramePayload>("frame_probe", { surface, action, ms });
}

function row(run: FramePayload): string {
  const signature = shifts(run);
  const commitSteps = run.steps.filter((step) => (step.commits ?? 0) > 0).length;
  return [
    `| ${run.surface} | ${run.action} | ${run.frames} | ${run.p50} | ${run.p95} | ${run.max}`,
    `${run.long20} | ${run.LayoutCount} | ${run.RecalcStyleCount} | ${run.ScriptDurationMs}`,
    `${run.invokeCount} | ${signature.rows} | ${signature.listMove} | ${signature.width} | ${signature.input} | ${signature.doubleCommit} | ${commitSteps} | ${signature.animPeak} | ${signature.animEnd} |`,
  ].join(" ");
}

console.log(
  "| surface | action | frames | p50 | p95 | max | >20ms | layouts | style | script ms | invokes | rowshift | listtop | listwidth | input | 2×commit/step | commit steps | animPeak | animEnd |",
);
console.log(
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
);

const runs: FramePayload[] = [];

for (const entry of PLAN) {
  const output: FramePayload[] = [];
  // Start closed so `open` measures a genuine mount, not an already-open surface.
  await probe(entry.surface, "close").catch(() => undefined);
  const open = await probe(entry.surface, "open", 2_000).catch((error: unknown) => {
    console.error(`open failed on ${entry.surface}: ${String(error)}`);
    return null;
  });
  if (!open) continue;
  output.push(open);
  output.push(await probe(entry.surface, "type:bri"));
  output.push(await probe(entry.surface, "type:a"));
  output.push(await probe(entry.surface, "arrow"));
  output.push(await probe(entry.surface, "backspace:2"));
  // A wide query: the 25k vault answers with thousands of rows.
  output.push(await probe(entry.surface, "type:qui", 1_200));
  if (entry.surface === "palette" || entry.surface === "switcher") {
    // A fresh window after typing: in-flight beats must decay to zero.
    output.push(await probe(entry.surface, "idle", 400));
  }
  if (entry.modal) {
    await probe(entry.surface, "escape").catch(() => undefined);
  }
  for (const run of output) console.log(row(run));
  runs.push(...output);
}

for (const run of runs) {
  if (run.surface !== "palette" && run.surface !== "switcher") continue;
  if (!run.action.startsWith("type:")) continue;
  const signature = shifts(run);
  check(
    `${run.surface} ${run.action}: no queued animations`,
    signature.animPeak <= MAX_REFLOW_ROWS,
    `peak=${signature.animPeak}, rows=${MAX_REFLOW_ROWS}`,
  );
  check(
    `${run.surface} ${run.action}: one animation per row`,
    run.reflowTrace.every((frame) => frame.rows.every((row) => row.animations <= 1)),
    JSON.stringify(run.reflowTrace.map((frame) => frame.rows.map((row) => row.animations))),
  );
}
for (const run of runs) {
  if (run.action !== "idle") continue;
  check(
    `${run.surface}: in-flight motion settles`,
    shifts(run).animEnd === 0,
    `end=${shifts(run).animEnd}`,
  );
}

interface Latency {
  p50: number;
  p95: number;
  max: number;
}
const latency: Record<string, Latency> = {};
for (const run of runs) {
  latency[`${run.surface}:${run.action}`] = { p50: run.p50, p95: run.p95, max: run.max };
}
const out = arg("out");
if (out) writeFileSync(out, `${JSON.stringify(latency, null, 2)}\n`);
const baselinePath = arg("baseline");
if (baselinePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, "utf-8")) as Record<string, Latency>;
  for (const [key, now] of Object.entries(latency)) {
    const before = baseline[key];
    if (!before) continue;
    // Frame-cadence noise is real; a regression is a p95 outside the earlier
    // frame budget plus a one-frame allowance, not a single slow sample.
    const limit = before.p95 * 1.25 + 1;
    check(`${key}: p95 within baseline`, now.p95 <= limit, `now=${now.p95}, baseline=${before.p95}, limit=${limit}`);
  }
}

await probe("palette", "close").catch(() => undefined);
const sample = await api.call<{ names: { name: string; commits: number }[] }>("react_probe", {
  surface: "palette",
  ms: 800,
});
const top = (sample.names ?? []).slice(0, 8);
console.log(`\nreact_probe palette names: ${top.map((n) => `${n.name}=${n.commits}`).join(", ")}`);

const paint = await api.call<Record<string, number>>("paint_probe", {
  surface: "palette",
  action: "type:bri",
  ms: 900,
});
console.log(`paint_probe palette: ${JSON.stringify(paint)}`);

process.exitCode = report("typing.baseline", Date.now() - started);
