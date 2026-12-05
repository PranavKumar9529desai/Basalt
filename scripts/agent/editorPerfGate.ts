/**
 * Compound CDP + renderer performance gate (`editor_perf_gate`).
 *
 * Drives one editor scenario while collecting frame gaps, Chromium layout/style
 * counters, React commits, Lens rebuild/widget balance, and a final DOM audit.
 */
import type { Cdp } from "./cdp";

export interface PerfGateContext {
  build: string;
  callRenderer: <T = unknown>(
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<T>;
}

const SCENARIOS = [
  "typing-burst",
  "fast-scroll",
  "tab-switch",
  "fold-toggle",
] as const;
type Scenario = (typeof SCENARIOS)[number];

interface EditorStatePayload {
  path: string | null;
  lines: number;
  hasEditor: boolean;
}

interface ProbeSummary {
  gaps: number[];
  react: { commits: number; mounts: number } | null;
}

interface LensStatePayload {
  attached: boolean;
  totals?: { docChanges?: number; frames?: number };
  rebuild?: {
    builds: number;
    nodesVisited: number;
    docBytesVisited: number;
    ranges: number;
    widgetRanges: number;
    domReuse: number | null;
    eqHitRate: number | null;
  };
  perKeystroke?: {
    keystrokes: number;
    buildsPerKey: number;
    rangesPerKey: number;
    docBytesPerKey: number;
  };
  flags?: string[];
}

interface LensWidgetsPayload {
  specs?: { items?: Array<{ specId: string; domBalance: number; constructs: number; destroys: number }> };
}

interface DomAuditPayload {
  ok: boolean;
  heightDrift?: { checked: number; totalDrifted: number; maxDriftPx: number };
  focusTraps?: unknown[];
  scrollOverflowPx?: number;
  previewOverlaps?: number;
  lensBalance?: {
    attached: boolean;
    leakedSpecs: Array<{ specId: string; domBalance: number }>;
  };
}

function round(value: number, digits = 1): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(fraction * sorted.length) - 1),
  );
  return round(sorted[idx]!);
}

function numArg(args: Record<string, unknown>, key: string, fallback: number): number {
  const val = args[key];
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

async function waitRaf(cdp: Cdp, count = 2): Promise<void> {
  const capMs = count * 50 + 50;
  await cdp.evaluate(
    `new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(true); } };
      let left = ${count};
      const tick = () => { if (--left <= 0) fin(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      setTimeout(fin, ${capMs});
    })`,
    { awaitPromise: true, timeoutMs: 5_000 },
  );
}

async function readMetrics(cdp: Cdp): Promise<Map<string, number>> {
  const result = await cdp.send<{ metrics: { name: string; value: number }[] }>(
    "Performance.getMetrics",
  );
  return new Map(result.metrics.map((m) => [m.name, m.value]));
}

export async function editorPerfGate(
  cdp: Cdp,
  args: Record<string, unknown>,
  ctx: PerfGateContext,
): Promise<unknown> {
  const scenario = (
    typeof args.scenario === "string" ? args.scenario : "typing-burst"
  ) as Scenario;
  if (!(SCENARIOS as readonly string[]).includes(scenario)) {
    throw new Error(
      `editor_perf_gate: unknown scenario "${String(args.scenario)}"; valid: ${SCENARIOS.join(", ")}`,
    );
  }

  const budgetMs = Math.max(1, numArg(args, "budgetMs", 16.7));
  const chars = Math.max(4, Math.min(120, Math.trunc(numArg(args, "chars", 24))));
  const steps = Math.max(4, Math.min(60, Math.trunc(numArg(args, "steps", 20))));
  const requestedPath = typeof args.path === "string" ? args.path.trim() : "";

  await cdp.send("Page.bringToFront").catch(() => undefined);
  const hasProbe = await cdp.evaluate<boolean>(
    "typeof window.__basaltProbe === 'object' && window.__basaltProbe !== null",
    { timeoutMs: 5_000 },
  );
  if (!hasProbe) {
    throw new Error(
      "editor_perf_gate: window.__basaltProbe missing (dev or VITE_BENCH build required)",
    );
  }

  if (requestedPath) {
    await ctx.callRenderer("note_open", { path: requestedPath, mode: "current" });
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      const ed = await ctx.callRenderer<EditorStatePayload>("editor_state");
      if (ed.path === requestedPath && ed.hasEditor) break;
      await new Promise((r) => setTimeout(r, 80));
    }
  }

  const editor = await ctx.callRenderer<EditorStatePayload>("editor_state");
  if (!editor.hasEditor || !editor.path) {
    throw new Error(
      "editor_perf_gate: no active markdown editor; open a note or pass `path`",
    );
  }
  const activePath = editor.path;

  const initialLens = await ctx.callRenderer<LensStatePayload>("lens_state");
  const wasAttached = initialLens.attached === true;
  await ctx.callRenderer("lens_arm", { on: true, reset: true });

  await cdp.send("Performance.enable");
  const beforeMetrics = await readMetrics(cdp);
  await cdp.evaluate(`window.__basaltProbe.begin("app")`, { timeoutMs: 5_000 });

  let revertRange: { from: number; to: number } | null = null;
  let failure: unknown = null;
  try {
    if (scenario === "typing-burst") {
      const targetLine = Math.min(5, Math.max(1, editor.lines));
      const sel = await ctx.callRenderer<{ head: number }>("editor_select", {
        path: activePath,
        line: targetLine,
        column: 1,
        focus: true,
      });
      const sample = "The quick brown fox jumps over the lazy dog. "
        .repeat(4)
        .slice(0, chars);
      await ctx.callRenderer("editor_type", {
        path: activePath,
        text: sample,
        mode: "type",
        perFrame: true,
      });
      revertRange = { from: sel.head, to: sel.head + sample.length };
      await waitRaf(cdp, 2);
    } else if (scenario === "fast-scroll") {
      await ctx.callRenderer("editor_scroll", {
        path: activePath,
        target: "bottom",
        steps,
      });
      await ctx.callRenderer("editor_scroll", {
        path: activePath,
        target: "top",
        steps: Math.max(4, Math.ceil(steps / 2)),
      });
    } else if (scenario === "tab-switch") {
      const tabs = await ctx.callRenderer<{
        items: Array<{ path: string; empty: boolean }>;
      }>("list_tabs", { limit: 50 });
      const other = tabs.items.find((t) => t.path !== activePath && !t.empty);
      if (!other) {
        throw new Error(
          "editor_perf_gate tab-switch requires a second open tab",
        );
      }
      await ctx.callRenderer("tab_activate", { path: other.path });
      await waitRaf(cdp, 2);
      await ctx.callRenderer("tab_activate", { path: activePath });
      await waitRaf(cdp, 2);
    } else if (scenario === "fold-toggle") {
      await ctx.callRenderer("command_execute", { id: "editor:fold-all" });
      await waitRaf(cdp, 2);
      await ctx.callRenderer("command_execute", { id: "editor:unfold-all" });
      await waitRaf(cdp, 2);
    }
  } catch (err) {
    failure = err;
  }

  const probeRun = await cdp.evaluate<ProbeSummary>(
    "window.__basaltProbe.finish()",
    { timeoutMs: 5_000 },
  );
  const afterMetrics = await readMetrics(cdp);
  await cdp.send("Performance.disable").catch(() => undefined);

  const lensState = await ctx.callRenderer<LensStatePayload>("lens_state");
  const lensWidgets = await ctx.callRenderer<LensWidgetsPayload>("lens_widgets", {
    limit: 20,
  });
  const domAudit = await ctx.callRenderer<DomAuditPayload>("editor_dom_audit", {
    path: activePath,
  });

  if (revertRange) {
    await ctx
      .callRenderer("editor_type", {
        path: activePath,
        text: "",
        mode: "paste",
        replaceRange: revertRange,
      })
      .catch(() => undefined);
  }
  if (!wasAttached) {
    await ctx.callRenderer("lens_arm", { on: false }).catch(() => undefined);
  }

  if (failure !== null) throw failure;

  const sortedGaps = [...probeRun.gaps].sort((a, b) => a - b);
  const frames = {
    frames: sortedGaps.length,
    p50: percentile(sortedGaps, 0.5),
    p95: percentile(sortedGaps, 0.95),
    max: sortedGaps.length > 0 ? round(sortedGaps[sortedGaps.length - 1]!) : 0,
    long16: sortedGaps.filter((g) => g > 16.7).length,
    long33: sortedGaps.filter((g) => g > 33).length,
  };

  const delta = (k: string) => (afterMetrics.get(k) ?? 0) - (beforeMetrics.get(k) ?? 0);
  const chromium = {
    LayoutCount: Math.round(delta("LayoutCount")),
    LayoutDurationMs: round(delta("LayoutDuration") * 1000),
    RecalcStyleCount: Math.round(delta("RecalcStyleCount")),
    RecalcStyleDurationMs: round(delta("RecalcStyleDuration") * 1000),
    ScriptDurationMs: round(delta("ScriptDuration") * 1000),
  };

  const leakedSpecs = (lensWidgets.specs?.items ?? []).filter(
    (s) => s.domBalance !== 0,
  );
  const flags = lensState.flags ?? [];
  const checks = [
    {
      name: `frame p95 <= ${budgetMs}ms`,
      pass: frames.p95 <= budgetMs,
      actual: `${frames.p95}ms`,
    },
    {
      name: "zero widget DOM leaks",
      pass: leakedSpecs.length === 0,
      actual: `${leakedSpecs.length} leaked`,
    },
    {
      name: "no structural Lens flags",
      pass: flags.length === 0,
      actual: flags.join(", ") || "none",
    },
    {
      name: "editor DOM audit clean",
      pass: domAudit.ok === true,
      actual: `ok=${String(domAudit.ok)}`,
    },
  ];

  const pass = checks.every((c) => c.pass);
  return {
    scenario,
    path: activePath,
    build: ctx.build,
    caveat:
      ctx.build === "dev"
        ? "dev build inflates frame and script timings (HMR, unminified React); use VITE_BENCH=1 for hard ms gates"
        : undefined,
    budgetMs,
    pass,
    frames,
    chromium,
    react: probeRun.react,
    lens: {
      totals: lensState.totals ?? null,
      rebuild: lensState.rebuild ?? null,
      perKeystroke: lensState.perKeystroke ?? null,
      flags,
      leakedSpecs,
    },
    domAudit,
    checks,
  };
}
