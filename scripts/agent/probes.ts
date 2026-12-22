/**
 * CDP half of the typing-surface probes.
 *
 * The page half (`shared/agent/tools/probe.ts`) replays keystrokes and samples
 * what the DOM did; these tools add the numbers a page cannot read: Chromium's
 * `Performance.getMetrics` counters and a `Tracing` capture. Both halves run
 * one window — `begin` → drive the action → `finish` — so a metric delta is
 * is the delta of the interaction that was just measured.
 *
 * Only `cdp.ts` speaks the protocol; this module composes its calls.
 */
import type { Cdp } from "./cdp";
import { editorPerfGate, type PerfGateContext } from "./editorPerfGate";
import type { ObservationSummary } from "../../apps/desktop/src/renderer/shared/agent/tools/probe-types";

type Args = Record<string, unknown>;

interface ProbeStep {
  action: string;
  valueLength: number | null;
  ms: number;
  commits: number | null;
  mounts: number | null;
  inputId: number | null;
  listClientWidth: number | null;
  listClientHeight: number | null;
  listScrollHeight: number | null;
  listTop: number | null;
  listScrollTop: number | null;
  rowTops: number[];
  rowKeys: string[];
  rowCount: number | null;
  /** WAAPI animations running on the surface's rows at this step. */
  activeAnimations: number;
  /** WAAPI animations on each of the first sampled rows. */
  rowAnimations: number[];
  /** Shared drag shield was up when this step was sampled. */
  dragShield: boolean;
  syncCommits: number | null;
  syncRowTops: number[];
  syncListClientWidth: number | null;
  syncInputId: number | null;
  syncMs: number;
}

interface ReflowRowFrame {
  key: string;
  x: number;
  y: number;
  animations: number;
}

interface ReflowFrame {
  t: number;
  rows: ReflowRowFrame[];
  activeAnimations: number;
}

interface ProbeRun {
  surface: string;
  gaps: number[];
  rafSamples: number;
  invokeCount: number;
  invokes: { name: string; ms: number }[];
  steps: ProbeStep[];
  react: {
    commits: number;
    mounts: number;
    truncated: boolean;
    durations: boolean;
    names: { name: string; commits: number; mounts: number; maxActualDuration: number }[];
  } | null;
  inputIds: number[];
  /** One row-position/animation sample per frame for the whole window. */
  reflowTrace: ReflowFrame[];
  /** Surface-agnostic layout-read, mutation, shift and long-frame evidence. */
  observe: ObservationSummary | null;
  /** Workspace tab-activation evidence for the `tabs` surface. */
  tabs: {
    switches: number;
    warmup: number;
    layoutReads: number;
    layoutReadStacks: string[];
    mutatedNodes: number;
    foreignMutations: number;
    maxActivationCommits: number | null;
    samples: unknown[];
  } | null;
}

interface TraceEvent {
  name: string;
  dur?: number;
  args?: {
    layerId?: number;
    data?: {
      layerId?: number;
      reason?: string;
    };
  };
}

/** Trace event names worth keeping; everything else is dropped as it streams in. */
const KEPT_TRACE_EVENTS: Record<string, true> = {
  Paint: true,
  PaintImage: true,
  UpdateLayer: true,
  Layerize: true,
  CompositeLayers: true,
  RasterTask: true,
  Layout: true,
  UpdateLayoutTree: true,
  BeginMainFrame: true,
  DrawFrame: true,
  LayoutInvalidationTracking: true,
  StyleRecalculationInvalidationTracking: true,
};

function str(args: Args, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value : "";
}

function num(args: Args, key: string, fallback: number): number {
  const value = args[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function round(value: number, digits = 1): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return round(sorted[index] as number);
}

function frameStats(gaps: number[]) {
  const sorted = [...gaps].sort((a, b) => a - b);
  return {
    frames: gaps.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted.length > 0 ? round(sorted[sorted.length - 1] as number) : 0,
    long20: gaps.filter((gap) => gap > 20).length,
    long33: gaps.filter((gap) => gap > 33).length,
  };
}

async function requireHelper(cdp: Cdp): Promise<void> {
  const present = await cdp.evaluate<boolean>(
    "typeof window.__basaltProbe === 'object' && window.__basaltProbe !== null",
    { timeoutMs: 5_000 },
  );
  if (!present) {
    throw new Error(
      "this build has no probe helper — rebuild the renderer (bun run build:debug:quick:bench) and restart the app",
    );
  }
}

async function readMetrics(cdp: Cdp): Promise<Map<string, number>> {
  const result = await cdp.send<{ metrics: { name: string; value: number }[] }>(
    "Performance.getMetrics",
  );
  return new Map(result.metrics.map((metric) => [metric.name, metric.value]));
}

interface ProbeWindow {
  run: ProbeRun;
  before: Map<string, number>;
  after: Map<string, number>;
  actionMs: number;
}

/**
 * Drive one action with the page sampling on both sides of it. `around` runs
 * after the metric snapshot and before the action (tracing start), `after`
 * runs before the closing snapshot.
 */
async function measureWindow(
  cdp: Cdp,
  surface: string,
  action: string,
  budgetMs: number,
): Promise<ProbeWindow> {
  await requireHelper(cdp);
  await cdp.send("Performance.enable");
  const before = await readMetrics(cdp);
  await cdp.evaluate(`window.__basaltProbe.begin(${JSON.stringify(surface)})`, {
    timeoutMs: 5_000,
  });
  const started = Date.now();
  let failure: unknown = null;
  try {
    await cdp.evaluate(
      `window.__basaltProbe.action(${JSON.stringify(action)}, ${budgetMs})`,
      { awaitPromise: true, timeoutMs: budgetMs + 25_000 },
    );
  } catch (error) {
    failure = error;
  }
  // `finish` restores the invoke wrapper and stops the rAF loop, so it runs on
  // the failure path too; otherwise the app stays instrumented for the next probe.
  const run = await cdp.evaluate<ProbeRun>("window.__basaltProbe.finish()", {
    timeoutMs: 5_000,
  });
  const after = await readMetrics(cdp);
  await cdp.send("Performance.disable").catch(() => undefined);
  if (failure !== null) throw failure;
  return { run, before, after, actionMs: Date.now() - started };
}

function metricDelta(window: ProbeWindow, key: string): number {
  return (window.after.get(key) ?? 0) - (window.before.get(key) ?? 0);
}

function summarize(window: ProbeWindow) {
  return {
    ...frameStats(window.run.gaps),
    LayoutCount: Math.round(metricDelta(window, "LayoutCount")),
    LayoutDurationMs: round(metricDelta(window, "LayoutDuration") * 1000),
    RecalcStyleCount: Math.round(metricDelta(window, "RecalcStyleCount")),
    RecalcStyleDurationMs: round(metricDelta(window, "RecalcStyleDuration") * 1000),
    ScriptDurationMs: round(metricDelta(window, "ScriptDuration") * 1000),
  };
}

/** Both probe tools need the same bounded per-step evidence. */
function stepsFor(run: ProbeRun) {
  return {
    steps: run.steps,
    rafSamples: run.rafSamples,
    inputIds: run.inputIds,
    react: run.react,
    reflowTrace: run.reflowTrace,
    observe: run.observe,
    tabs: run.tabs,
  };
}

export async function frameProbe(cdp: Cdp, args: Args): Promise<unknown> {
  const surface = str(args, "surface");
  if (!surface) throw new Error("frame_probe requires a `surface`");
  const action = str(args, "action") || "type";
  const window = await measureWindow(cdp, surface, action, num(args, "ms", 1_500));
  return {
    surface: window.run.surface,
    action,
    ...summarize(window),
    invokeCount: window.run.invokeCount,
    invokes: window.run.invokes,
    ...stepsFor(window.run),
  };
}

export async function paintProbe(cdp: Cdp, args: Args): Promise<unknown> {
  const surface = str(args, "surface");
  if (!surface) throw new Error("paint_probe requires a `surface`");
  const action = str(args, "action") || "type";
  const budgetMs = num(args, "ms", 1_500);

  await requireHelper(cdp);
  const events: TraceEvent[] = [];
  const offData = cdp.on("Tracing.dataCollected", (params) => {
    const value = params.value as TraceEvent[] | undefined;
    if (!value) return;
    for (const event of value) {
      if (KEPT_TRACE_EVENTS[event.name]) events.push(event);
    }
  });
  const complete = Promise.withResolvers<void>();
  const offComplete = cdp.on("Tracing.tracingComplete", () => complete.resolve());

  await cdp.send("Tracing.start", {
    categories:
      "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.invalidationTracking,blink,cc,gpu,benchmark",
    transferMode: "ReportEvents",
  });
  let run: ProbeRun | null = null;
  try {
    await cdp.evaluate(`window.__basaltProbe.begin(${JSON.stringify(surface)})`, {
      timeoutMs: 5_000,
    });
    try {
      await cdp.evaluate(
        `window.__basaltProbe.action(${JSON.stringify(action)}, ${budgetMs})`,
        { awaitPromise: true, timeoutMs: budgetMs + 25_000 },
      );
    } finally {
      run = await cdp.evaluate<ProbeRun>("window.__basaltProbe.finish()", {
        timeoutMs: 5_000,
      });
    }
  } finally {
    await cdp.send("Tracing.end").catch(() => undefined);
    // A trace that does not complete fails the call rather than hanging the CLI.
    await Promise.race([
      complete.promise,
      new Promise((resolve) => setTimeout(resolve, 10_000)),
    ]);
    offData();
    offComplete();
  }

  const paint = events.filter((event) => event.name === "Paint");
  const paintMs = paint.reduce((total, event) => total + (event.dur ?? 0), 0) / 1000;
  const layerIds = new Set<number>();
  for (const event of events) {
    const id = event.args?.layerId ?? event.args?.data?.layerId;
    if (typeof id === "number") layerIds.add(id);
  }
  const layoutMs =
    events
      .filter((event) => event.name === "Layout")
      .reduce((total, event) => total + (event.dur ?? 0), 0) / 1000;
  const recalcMs =
    events
      .filter((event) => event.name === "UpdateLayoutTree")
      .reduce((total, event) => total + (event.dur ?? 0), 0) / 1000;

  const invalidations = new Map<string, { event: string; reason: string; count: number }>();
  for (const event of events) {
    if (!event.name.endsWith("InvalidationTracking")) continue;
    const reason = event.args?.data?.reason ?? "(unspecified)";
    const key = `${event.name}|${reason}`;
    const row = invalidations.get(key) ?? { event: event.name, reason, count: 0 };
    row.count += 1;
    invalidations.set(key, row);
  }
  const invalidationRows = [...invalidations.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    surface: run?.surface ?? surface,
    action,
    paintMs: round(paintMs),
    paintSlices: paint.length,
    longPaint16: paint.filter((event) => (event.dur ?? 0) > 16_000).length,
    layers: layerIds.size,
    layoutMs: round(layoutMs),
    recalcStyleMs: round(recalcMs),
    mainFrames: events.filter((event) => event.name === "BeginMainFrame").length,
    traceEvents: events.length,
    invalidations: invalidationRows,
    ...(run ? stepsFor(run) : { steps: [], rafSamples: 0, inputIds: [], react: null, reflowTrace: [], observe: null, tabs: null }),
  };
}

export async function reactProbe(cdp: Cdp, args: Args): Promise<unknown> {
  const surface = str(args, "surface");
  if (!surface) throw new Error("react_probe requires a `surface`");
  const menuSurface = surface === "context-menu" || surface === "insert-menu";
  await requireHelper(cdp);
  // Commit attribution is about typing, not about the open: open outside the
  // measured window so the first keystroke is not charged the mount.
  if (!menuSurface) {
    await cdp.evaluate(`window.__basaltProbe.ensureOpen(${JSON.stringify(surface)})`, {
      awaitPromise: true,
      timeoutMs: 10_000,
    });
  }
  const window = await measureWindow(
    cdp,
    surface,
    menuSurface ? "open" : "type",
    num(args, "ms", 1_200),
  );
  const steps = window.run.steps;
  const inputIds = [...new Set(steps.map((step) => step.inputId).filter((id) => id !== null))];
  return {
    surface: window.run.surface,
    commits: window.run.react?.commits ?? null,
    mounts: window.run.react?.mounts ?? null,
    truncated: window.run.react?.truncated ?? null,
    durations: window.run.react?.durations ?? null,
    names: window.run.react?.names ?? null,
    inputIdentity: {
      distinct: inputIds.length,
      changed: inputIds.length > 1,
      ids: inputIds,
    },
    commitsPerStep: steps.map((step) => ({
      action: step.action,
      sync: step.syncCommits,
      total: step.commits,
      rowsChanged: step.syncRowTops.join(",") !== step.rowTops.join(","),
    })),
    rafSamples: window.run.rafSamples,
    observe: window.run.observe,
    ...frameStats(window.run.gaps),
  };
}

/** Dispatch a cdp-runtime tool by catalog name. Called by `session.tryCall`. */
export async function runCdpTool(
  name: string,
  cdp: Cdp,
  args: Args,
  ctx?: PerfGateContext,
): Promise<unknown> {
  if (name === "frame_probe") return frameProbe(cdp, args);
  if (name === "paint_probe") return paintProbe(cdp, args);
  if (name === "react_probe") return reactProbe(cdp, args);
  if (name === "editor_perf_gate") {
    if (!ctx) throw new Error("editor_perf_gate requires a session context");
    return editorPerfGate(cdp, args, ctx);
  }
  throw new Error(`"${name}" is not a CDP tool; its implementation lives in the renderer`);
}
