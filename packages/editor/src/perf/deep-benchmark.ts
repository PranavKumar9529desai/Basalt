/**
 * Deep benchmark harness — async frame-aware typing benchmark with structural
 * telemetry (rebuildStats, lens specSummary, requestMeasure sites, V8 heap + DOM node deltas).
 *
 * Interaction scenarios resolve cursor anchors from the syntax tree inside
 * the visible viewport.
 */
import { syntaxTree } from "@codemirror/language";
import { EditorState, type Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { editorBenchmarkState } from "./benchmarkState";
import {
  type ContentProfile,
  SIZE_TIERS,
  generateProfileDoc,
  keystrokesForSize,
} from "./fixtures";
import { lens } from "./lens/index";
import type { MeasureSite, SpecSummary } from "./lens/types";
import {
  rebuildStats,
  resetRebuildStats,
  widgetDomReuse,
  widgetEqHitRate,
} from "./rebuild-stats";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type InteractionScenario =
  | "prose-type"
  | "widget-adjacent"
  | "newline-enter"
  | "delete-burst"
  | "scroll-then-type";

export interface DeepBenchmarkRow {
  variant?: string;
  error?: string;
  profile: ContentProfile;
  scenario: InteractionScenario;
  sizeBytes: number;
  setDocMs: number;
  samples: number;

  dispatchP50Ms: number;
  dispatchP95Ms: number;
  dispatchMaxMs: number;
  frameP50Ms: number;
  frameP95Ms: number;
  frameMaxMs: number;
  frameTimeouts: number;

  buildsPerKey: number;
  rangesPerKey: number;
  widgetRangesPerKey: number;
  nodesPerKey: number;
  docBytesPerKey: number;
  widgetsPerKey: number;
  toDomPerKey: number;
  eqHitsPerKey: number;
  eqMissesPerKey: number;
  widgetDomReuse: number | null;
  widgetEqHitRate: number | null;

  measuresPerKey: number;
  measureSites: Record<MeasureSite, number>;

  heapDeltaKB: number | null;
  domNodeDelta: number | null;
}

export interface DeepBenchmarkResult {
  rows: DeepBenchmarkRow[];
  specSummary: SpecSummary[];
}

export interface DeepBenchmarkOptions {
  profiles?: ContentProfile[];
  sizes?: number[];
  scenarios?: InteractionScenario[];
  seed?: number;
  extensions?: Extension[];
  variant?: string;
  /** Override sample counts (primarily for fast unit tests). */
  keystrokes?: number;
  warmup?: number;
}

export interface DeepIsolationVariant {
  name: string;
  extensions: Extension[];
}

// ---------------------------------------------------------------------------
// nextFrame
// ---------------------------------------------------------------------------

let frameTimeouts = 0;

export function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(finish);
    }
    setTimeout(() => {
      if (!done) frameTimeouts += 1;
      finish();
    }, 250);
  });
}

// ---------------------------------------------------------------------------
// Viewport + syntax-tree anchor resolution
// ---------------------------------------------------------------------------

function scrollAnchorIntoView(view: EditorView, pos: number): number {
  const clamped = Math.max(0, Math.min(pos, view.state.doc.length));
  view.dispatch({ selection: { anchor: clamped }, scrollIntoView: true });
  const target = view.lineBlockAt(clamped).top;
  if (Math.abs(view.scrollDOM.scrollTop - target) > 1) {
    view.scrollDOM.scrollTop = target;
  }
  const vp = view.viewport;
  if (clamped < vp.from || clamped > vp.to) {
    const slack =
      view.state.doc.lineAt(vp.from).length +
      view.state.doc.lineAt(vp.to).length;
    if (clamped < vp.from - slack || clamped > vp.to + slack) {
      throw new Error(
        `benchmark anchor ${clamped} is outside the viewport [${vp.from}, ${vp.to}]`,
      );
    }
  }
  return clamped;
}

const WIDGET_NODE_NAMES = new Set([
  "BlockMath",
  "InlineMath",
  "Table",
  "Image",
  "WikiLink",
  "EmbedMark",
]);

function findSyntaxAnchor(
  view: EditorView,
  targetNames: Set<string>,
  fallbackPos: number,
): number {
  const scrolled = scrollAnchorIntoView(view, fallbackPos);
  const vp = view.viewport;
  const tree = syntaxTree(view.state);
  let found: number | null = null;

  tree.iterate({
    from: vp.from,
    to: vp.to,
    enter: (node) => {
      if (found !== null) return false;
      if (targetNames.has(node.name)) {
        found = Math.min(node.to, Math.max(node.from + 1, node.from));
        return false;
      }
      return true;
    },
  });

  if (found !== null) {
    return scrollAnchorIntoView(view, found);
  }
  return scrolled;
}

function resolveScenarioAnchor(
  view: EditorView,
  scenario: InteractionScenario,
): number {
  if (scenario === "scroll-then-type") {
    return scrollAnchorIntoView(
      view,
      Math.floor(view.state.doc.length * 0.75),
    );
  }
  const mid = Math.floor(view.state.doc.length * 0.4);
  if (scenario === "widget-adjacent") {
    return findSyntaxAnchor(view, WIDGET_NODE_NAMES, mid);
  }
  return findSyntaxAnchor(view, new Set(["Paragraph"]), mid);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function captureResources(view: EditorView): {
  heapKB: number | null;
  domNodes: number;
} {
  const mem = (
    performance as unknown as { memory?: { usedJSHeapSize: number } }
  ).memory;
  return {
    heapKB: mem ? mem.usedJSHeapSize / 1024 : null,
    domNodes: view.dom.querySelectorAll("*").length,
  };
}

function stepEdit(
  view: EditorView,
  scenario: InteractionScenario,
  pos: number,
): number {
  if (scenario === "delete-burst") {
    if (pos < 1) return pos;
    view.dispatch({
      changes: { from: pos - 1, to: pos },
      selection: { anchor: pos - 1 },
      annotations: Transaction.userEvent.of("delete.backward"),
    });
    return pos - 1;
  }
  const insert = scenario === "newline-enter" ? "\n" : "x";
  view.dispatch({
    changes: { from: pos, insert },
    selection: { anchor: pos + 1 },
    annotations: Transaction.userEvent.of("input.type"),
  });
  return pos + 1;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

// ---------------------------------------------------------------------------
// Deep benchmark runner
// ---------------------------------------------------------------------------

/**
 * Async deep benchmark — measures sync dispatch, full rAF frame cost,
 * `rebuildStats`, `requestMeasure` counts + sites, `lens` widget specs,
 * and before/after heap + DOM node deltas.
 */
export async function runDeepBenchmark(
  view: EditorView,
  opts: DeepBenchmarkOptions = {},
): Promise<DeepBenchmarkResult> {
  const profiles = opts.profiles ?? ["heavy-mixed"];
  const sizes = opts.sizes ?? [10 * 1024, 100 * 1024, 500 * 1024, 1024 * 1024];
  const scenarios: InteractionScenario[] = opts.scenarios ?? [
    "prose-type",
    "widget-adjacent",
    "newline-enter",
  ];
  const seed = opts.seed ?? 0x9e3779b9;

  const originalState = view.state;
  const originalDoc = originalState.doc.toString();
  const originalAnchor = originalState.selection.main.anchor;
  const rows: DeepBenchmarkRow[] = [];

  const wasLensAttached = lens.isAttached();
  if (!wasLensAttached) {
    lens.attach(view);
  }

  let measureCount = 0;
  const originalRequestMeasure = view.requestMeasure.bind(view);
  view.requestMeasure = (...args: Parameters<EditorView["requestMeasure"]>) => {
    measureCount += 1;
    return originalRequestMeasure(...args);
  };

  const prevActive = editorBenchmarkState.active;
  editorBenchmarkState.active = true;
  let specSummary: SpecSummary[] = [];

  try {
    if (opts.extensions) {
      view.setState(
        EditorState.create({ doc: originalDoc, extensions: opts.extensions }),
      );
    }

    for (const profile of profiles) {
      for (const size of sizes) {
        const doc = generateProfileDoc(profile, size, seed);
        const defaults = keystrokesForSize(size);
        const keystrokes = opts.keystrokes ?? defaults.keystrokes;
        const warmup = opts.warmup ?? defaults.warmup;

        for (const scenario of scenarios) {
          if (scenario === "scroll-then-type" && size < 1024 * 1024) continue;

          const t0 = performance.now();
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: doc },
          });
          const setDocMs = performance.now() - t0;
          await nextFrame();

          let pos = resolveScenarioAnchor(view, scenario);
          if (scenario === "scroll-then-type") {
            await nextFrame();
          }

          const resBefore = captureResources(view);

          for (let i = 0; i < warmup; i++) {
            pos = stepEdit(view, scenario, pos);
            await nextFrame();
          }

          const timeoutsBefore = frameTimeouts;
          measureCount = 0;
          resetRebuildStats();
          lens.reset();

          const dispatchSamples: number[] = [];
          const frameSamples: number[] = [];

          for (let i = 0; i < keystrokes; i++) {
            if (scenario === "delete-burst" && pos < 1) break;
            const s = performance.now();
            pos = stepEdit(view, scenario, pos);
            const dispatchMs = performance.now() - s;
            await nextFrame();
            const frameMs = performance.now() - s;

            dispatchSamples.push(dispatchMs);
            frameSamples.push(frameMs);
          }

          const resAfter = captureResources(view);
          const lensSnap = lens.snapshot();

          dispatchSamples.sort((a, b) => a - b);
          frameSamples.sort((a, b) => a - b);

          const n = Math.max(1, dispatchSamples.length);

          rows.push({
            variant: opts.variant,
            profile,
            scenario,
            sizeBytes: size,
            setDocMs,
            samples: dispatchSamples.length,

            dispatchP50Ms: percentile(dispatchSamples, 0.5),
            dispatchP95Ms: percentile(dispatchSamples, 0.95),
            dispatchMaxMs: dispatchSamples[dispatchSamples.length - 1] ?? 0,
            frameP50Ms: percentile(frameSamples, 0.5),
            frameP95Ms: percentile(frameSamples, 0.95),
            frameMaxMs: frameSamples[frameSamples.length - 1] ?? 0,
            frameTimeouts: frameTimeouts - timeoutsBefore,

            buildsPerKey: rebuildStats.builds / n,
            rangesPerKey: rebuildStats.ranges / n,
            widgetRangesPerKey: rebuildStats.widgetRanges / n,
            nodesPerKey: rebuildStats.nodesVisited / n,
            docBytesPerKey: rebuildStats.docBytesVisited / n,
            widgetsPerKey: rebuildStats.widgets / n,
            toDomPerKey: rebuildStats.toDom / n,
            eqHitsPerKey: rebuildStats.eqHits / n,
            eqMissesPerKey: rebuildStats.eqMisses / n,
            widgetDomReuse: widgetDomReuse(),
            widgetEqHitRate: widgetEqHitRate(),

            measuresPerKey: measureCount / n,
            measureSites: { ...lensSnap.measures },

            heapDeltaKB:
              resBefore.heapKB != null && resAfter.heapKB != null
                ? resAfter.heapKB - resBefore.heapKB
                : null,
            domNodeDelta: resAfter.domNodes - resBefore.domNodes,
          });
        }
      }
    }
    specSummary = lens.specSummary();
  } finally {
    view.requestMeasure = originalRequestMeasure;
    if (!wasLensAttached) {
      lens.detach();
    }
    if (opts.extensions) {
      view.setState(originalState);
    } else {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: originalDoc },
        selection: { anchor: Math.min(originalAnchor, originalDoc.length) },
      });
    }
    editorBenchmarkState.active = prevActive;
  }

  return { rows, specSummary };
}

/**
 * Run the standard spec matrix (`heavy-mixed` across `10KB → 2MB`, plus
 * specialized profiles at `100KB` and `1MB`), or an explicit override.
 */
export async function runDefaultDeepBenchmark(
  view: EditorView,
  override?: DeepBenchmarkOptions,
): Promise<DeepBenchmarkResult> {
  if (override) return runDeepBenchmark(view, override);
  const scenarios: InteractionScenario[] = [
    "prose-type",
    "widget-adjacent",
    "newline-enter",
    "scroll-then-type",
  ];
  const heavy = await runDeepBenchmark(view, {
    profiles: ["heavy-mixed"],
    sizes: SIZE_TIERS,
    scenarios,
  });
  const specialized = await runDeepBenchmark(view, {
    profiles: [
      "math-physics-storm",
      "asset-media-heavy",
      "table-callout-dense",
    ],
    sizes: [100 * 1024, 1024 * 1024],
    scenarios,
  });
  return {
    rows: [...heavy.rows, ...specialized.rows],
    specSummary: [...heavy.specSummary, ...specialized.specSummary],
  };
}

/**
 * Async extension-isolation runner using the same frame + `rebuildStats` +
 * `heavy-mixed` pipeline as `runDeepBenchmark`.
 */
export async function runDeepIsolationBenchmark(
  view: EditorView,
  variants: DeepIsolationVariant[],
  opts: Omit<DeepBenchmarkOptions, "extensions" | "variant"> = {},
): Promise<DeepBenchmarkResult> {
  const originalState = view.state;
  const rows: DeepBenchmarkRow[] = [];
  const allSpecs = new Map<string, SpecSummary>();

  for (const variant of variants) {
    try {
      const res = await runDeepBenchmark(view, {
        ...opts,
        profiles: opts.profiles ?? ["heavy-mixed"],
        sizes: opts.sizes ?? [100 * 1024, 1024 * 1024],
        scenarios: opts.scenarios ?? ["prose-type"],
        extensions: variant.extensions,
        variant: variant.name,
      });
      rows.push(...res.rows);
      for (const s of res.specSummary) {
        const prev = allSpecs.get(s.specId);
        if (!prev || s.toDomMs > prev.toDomMs) {
          allSpecs.set(s.specId, s);
        }
      }
    } catch (err) {
      rows.push({
        variant: variant.name,
        error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        profile: "heavy-mixed",
        scenario: "prose-type",
        sizeBytes: 0,
        setDocMs: 0,
        samples: 0,
        dispatchP50Ms: 0,
        dispatchP95Ms: 0,
        dispatchMaxMs: 0,
        frameP50Ms: 0,
        frameP95Ms: 0,
        frameMaxMs: 0,
        frameTimeouts: 0,
        buildsPerKey: 0,
        rangesPerKey: 0,
        widgetRangesPerKey: 0,
        nodesPerKey: 0,
        docBytesPerKey: 0,
        widgetsPerKey: 0,
        toDomPerKey: 0,
        eqHitsPerKey: 0,
        eqMissesPerKey: 0,
        widgetDomReuse: null,
        widgetEqHitRate: null,
        measuresPerKey: 0,
        measureSites: {
          "block-controller": 0,
          "embed-media": 0,
          capabilities: 0,
        },
        heapDeltaKB: null,
        domNodeDelta: null,
      });
      try {
        view.setState(originalState);
      } catch {
        // Best-effort state restoration.
      }
    }
  }

  try {
    view.setState(originalState);
  } catch {
    // Best-effort final restoration.
  }

  return {
    rows,
    specSummary: [...allSpecs.values()].sort((a, b) => b.toDomMs - a.toDomMs),
  };
}

// ---------------------------------------------------------------------------
// Report formatting
// ---------------------------------------------------------------------------

export function formatDeepBenchmarkReport(
  title: string,
  result: DeepBenchmarkResult,
): string {
  const hasVariants = result.rows.some((r) => r.variant !== undefined);
  const lines: string[] = [
    `# ${title}`,
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${typeof navigator !== "undefined" ? navigator.userAgent : "node"}`,
    `- frame budget: 16.67ms (60fps) / 8.33ms (120fps)`,
    `- "frame" = dispatch + next rAF (measure, layout, paint)`,
    "",
  ];

  // --- Timing table ---
  lines.push("## Timing Results", "");
  lines.push(
    hasVariants
      ? "| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max | frame p50 | frame p95 | frame max | timeouts | samples |"
      : "| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max | frame p50 | frame p95 | frame max | timeouts | samples |",
  );
  lines.push(
    hasVariants
      ? "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
      : "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const r of result.rows) {
    if (r.error) {
      lines.push(`| ${r.variant ?? "?"} | **ERROR: ${r.error}** |`);
      continue;
    }
    const prefix = hasVariants ? `${r.variant ?? "?"} | ` : "";
    lines.push(
      `| ${prefix}${r.profile} | ${r.scenario} | ${(r.sizeBytes / 1024).toFixed(0)} | ${r.dispatchP50Ms.toFixed(2)} | ${r.dispatchP95Ms.toFixed(2)} | ${r.dispatchMaxMs.toFixed(2)} | ${r.frameP50Ms.toFixed(2)} | ${r.frameP95Ms.toFixed(2)} | ${r.frameMaxMs.toFixed(2)} | ${r.frameTimeouts} | ${r.samples} |`,
    );
  }
  lines.push("");

  // --- Structural telemetry table ---
  lines.push("## Structural Telemetry (per-keystroke)", "");
  lines.push(
    hasVariants
      ? "| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |"
      : "| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |",
  );
  lines.push(
    hasVariants
      ? "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
      : "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const r of result.rows) {
    if (r.error) continue;
    const prefix = hasVariants ? `${r.variant ?? "?"} | ` : "";
    const ms = r.measureSites;
    const sites = `${r.measuresPerKey.toFixed(2)} (${ms["block-controller"]}/${ms["embed-media"]}/${ms.capabilities})`;
    lines.push(
      `| ${prefix}${r.profile} | ${r.scenario} | ${(r.sizeBytes / 1024).toFixed(0)} | ${r.buildsPerKey.toFixed(2)} | ${r.rangesPerKey.toFixed(1)} | ${r.widgetRangesPerKey.toFixed(2)} | ${r.nodesPerKey.toFixed(1)} | ${r.docBytesPerKey.toFixed(0)} | ${r.widgetsPerKey.toFixed(2)} | ${r.toDomPerKey.toFixed(2)} | ${r.eqHitsPerKey.toFixed(2)} | ${r.eqMissesPerKey.toFixed(2)} | ${r.widgetDomReuse == null ? "n/a" : r.widgetDomReuse.toFixed(3)} | ${sites} |`,
    );
  }
  lines.push("");

  // --- Resource delta table ---
  lines.push("## Resource Deltas (before/after tier)", "");
  lines.push("| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const r of result.rows) {
    if (r.error) continue;
    lines.push(
      `| ${r.profile} | ${r.scenario} | ${(r.sizeBytes / 1024).toFixed(0)} | ${r.heapDeltaKB != null ? r.heapDeltaKB.toFixed(1) : "n/a"} | ${r.domNodeDelta ?? "n/a"} | ${r.setDocMs.toFixed(1)} |`,
    );
  }
  lines.push("");

  // --- Lens spec summary ---
  if (result.specSummary.length > 0) {
    lines.push("## Top Widget Specs (by toDomMs)", "");
    lines.push(
      "| specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |",
    );
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    const top5 = result.specSummary
      .slice()
      .sort((a, b) => b.toDomMs - a.toDomMs)
      .slice(0, 5);
    for (const s of top5) {
      lines.push(
        `| ${s.specId} | ${s.constructs} | ${s.toDom} | ${s.domUpdates} | ${s.eqMisses} | ${s.domBalance} | ${s.toDomMs.toFixed(2)} | ${s.avgToDomMs.toFixed(3)} |`,
      );
    }
    lines.push("");
  }

  // --- Verdict ---
  lines.push("## Verdict", "");
  const valid = result.rows.filter((r) => !r.error);
  const over60 = valid.filter((r) => r.frameP95Ms > 16.67);
  const over120 = valid.filter(
    (r) => r.frameP95Ms > 8.33 && r.frameP95Ms <= 16.67,
  );
  if (over60.length === 0) {
    lines.push("✅ All scenarios within 60fps frame budget (16.67ms).");
  } else {
    lines.push(`⚠️ ${over60.length} scenario(s) exceed 60fps frame budget:`);
    for (const r of over60) {
      const label = r.variant ? `${r.variant} ` : "";
      lines.push(
        `  - ${label}${r.profile}/${r.scenario}@${(r.sizeBytes / 1024).toFixed(0)}KB: frame p95 = ${r.frameP95Ms.toFixed(2)}ms`,
      );
    }
  }
  if (over120.length > 0) {
    lines.push(
      `📊 ${over120.length} scenario(s) exceed 120fps budget but within 60fps.`,
    );
  }
  lines.push("");

  return lines.join("\n");
}
