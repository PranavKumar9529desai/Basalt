#!/usr/bin/env bun
/**
 * `agent:profile` — cost attribution over CDP, for the questions Lens cannot
 * answer: which spec burns CPU, what the layout counters did, how many DOM
 * nodes/listeners a window added.
 *
 * Uses the one protocol client (`scripts/agent/cdp.ts`); no WebSocket code here.
 * Output is bounded: a debugging answer that costs 50 KB of context is worse
 * than no answer.
 */
import { connect, resolvePort, type Cdp } from "./cdp";

const DEFAULT_MS = 2_000;
const MAX_ROWS = 15;

type Tool = "cpu" | "dom" | "layout";

interface ProfileNode {
  id: number;
  functionName?: string;
  url?: string;
  callFrame?: { functionName?: string; url?: string };
}

interface Profile {
  nodes: ProfileNode[];
  samples?: number[];
  timeDeltas?: number[];
  startTime: number;
  endTime: number;
}

function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : fallback;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function tool(): Tool {
  const value = arg("tool", "cpu");
  if (value === "cpu" || value === "dom" || value === "layout") return value;
  throw new Error(`unknown --tool "${value}"; use cpu | dom | layout`);
}

async function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

async function cpuProfile(cdp: Cdp, ms: number): Promise<void> {
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 1000 });
  await cdp.send("Profiler.start");
  await sleep(ms);
  const { profile } = await cdp.send<{ profile: Profile }>("Profiler.stop");
  await cdp.send("Profiler.disable");

  const byId = new Map<number, ProfileNode>();
  for (const node of profile.nodes) byId.set(node.id, node);

  const selfMs = new Map<string, number>();
  const samples = profile.samples ?? [];
  const deltas = profile.timeDeltas ?? [];
  for (let i = 0; i < samples.length; i += 1) {
    const node = byId.get(samples[i]!);
    if (!node) continue;
    const name =
      node.callFrame?.functionName ||
      node.functionName ||
      node.callFrame?.url?.split("/").pop() ||
      "(anonymous)";
    const cost = (deltas[i] ?? 0) / 1000;
    selfMs.set(name, (selfMs.get(name) ?? 0) + cost);
  }

  const all = [...selfMs.entries()].sort((a, b) => b[1] - a[1]);
  const headroom = all
    .filter(([name]) => name === "(idle)" || name === "(program)")
    .reduce((sum, [, value]) => sum + value, 0);
  const rows = all.filter(([name]) => name !== "(idle)" && name !== "(program)");
  const total = all.reduce((sum, [, value]) => sum + value, 0) || 1;

  console.log(
    `cpu profile — ${ms}ms, self time, ${rows.length} functions, idle ${((headroom / total) * 100).toFixed(0)}%`,
  );
  console.log("| function | ms | % |");
  console.log("| --- | --- | --- |");
  for (const [name, value] of rows.slice(0, MAX_ROWS)) {
    console.log(`| ${name} | ${value.toFixed(1)} | ${((value / total) * 100).toFixed(1)} |`);
  }
  if (rows.length === 0) {
    console.log(
      "\nrenderer was idle for the whole window: interact with the app while the capture runs.",
    );
  }
  console.log(
    "\nper-spec cost comes from lens_widgets (`toDomMs`), not from this profile: V8 reports the shared BlockWidget function for every spec.",
  );
}

async function domCounters(cdp: Cdp, ms: number): Promise<void> {
  const before = await cdp.send<{ documents: number; nodes: number; jsEventListeners: number }>(
    "Memory.getDOMCounters",
  );
  await sleep(ms);
  const after = await cdp.send<{ documents: number; nodes: number; jsEventListeners: number }>(
    "Memory.getDOMCounters",
  );
  console.log(`dom counters — delta over ${ms}ms`);
  console.log("| counter | before | after | delta |");
  console.log("| --- | --- | --- | --- |");
  for (const key of ["documents", "nodes", "jsEventListeners"] as const) {
    const delta = after[key] - before[key];
    console.log(`| ${key} | ${before[key]} | ${after[key]} | ${delta >= 0 ? "+" : ""}${delta} |`);
  }
}

async function layoutMetrics(cdp: Cdp, ms: number): Promise<void> {
  await cdp.send("Performance.enable");
  const read = async () =>
    new Map(
      (await cdp.send<{ metrics: { name: string; value: number }[] }>("Performance.getMetrics"))
        .metrics.map((metric) => [metric.name, metric.value]),
    );
  const before = await read();
  await sleep(ms);
  const after = await read();
  const keys = [
    "LayoutCount",
    "RecalcStyleCount",
    "LayoutDuration",
    "RecalcStyleDuration",
    "ScriptDuration",
    "TaskDuration",
    "JSHeapUsedSize",
  ];
  console.log(`performance metrics — delta over ${ms}ms`);
  console.log("| metric | delta |");
  console.log("| --- | --- |");
  for (const key of keys) {
    const delta = (after.get(key) ?? 0) - (before.get(key) ?? 0);
    const shown = key.endsWith("Size")
      ? `${Math.round(delta / 1024)} KB`
      : key.endsWith("Count")
        ? String(Math.round(delta))
        : `${(delta * 1000).toFixed(1)} ms`;
    console.log(`| ${key} | ${shown} |`);
  }
  await cdp.send("Performance.disable");
}

async function main(): Promise<number> {
  if (flag("help")) {
    console.log(
      "usage: bun run agent:profile --tool cpu|dom|layout [--ms 2000]\n" +
        "  cpu    self time per function, plus a per-widget-spec rollup\n" +
        "  dom    DOM node / listener / document deltas\n" +
        "  layout LayoutCount, style recalc and script/task durations",
    );
    return 0;
  }

  let selected: Tool;
  let ms: number;
  try {
    selected = tool();
    const requested = Number(arg("ms", String(DEFAULT_MS)));
    // `--ms abc` must not become `sleep(NaN)` (an instant, misleading capture).
    ms = Math.max(200, Math.min(Number.isFinite(requested) ? requested : DEFAULT_MS, 30_000));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const portNumber = Number(arg("port"));
  const cdpPort = resolvePort(Number.isFinite(portNumber) ? portNumber : undefined);
  const cdp = await connect({ port: cdpPort, waitMs: 1_500 }).catch(() => null);
  if (!cdp) {
    console.error(
      `No CDP on 127.0.0.1:${cdpPort} — the app is not running. Start it with: bun run dev`,
    );
    return 2;
  }

  try {
    if (selected === "cpu") await cpuProfile(cdp, ms);
    else if (selected === "dom") await domCounters(cdp, ms);
    else await layoutMetrics(cdp, ms);
    return 0;
  } catch (error) {
    console.error(`profile failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    cdp.close();
  }
}

process.exit(await main());
