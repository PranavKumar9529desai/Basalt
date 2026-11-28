/**
 * Deep benchmark harness — async frame-aware typing benchmark with structural
 * telemetry (rebuildStats, lens specSummary, requestMeasure sites, V8 heap + DOM node deltas).
 *
 * Interaction scenarios resolve cursor anchors from the syntax tree inside
 * the visible viewport.
 */
import { syntaxTree } from "@codemirror/language";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { editorBenchmarkState } from "./benchmarkState";
import { editorPerfDriver } from "./editor-perf-driver";

export { nextFrame, scrollAnchorIntoView } from "./editor-perf-driver";

import {
  type ContentProfile,
  SIZE_TIERS,
  generateProfileDoc,
  keystrokesForSize,
} from "./fixtures";
import { lens } from "./lens/index";
import { mergeSpecSummaries } from "./lens/specs";
import type { MeasureSite, SpecSummary } from "./lens/types";
import {
  captureReplayContext,
  setReplaySeed,
  type ReplayContext,
  type ReplayRowSource,
} from "./lens/replay";
import { createBasaltGrammar } from "../syntax/registry";
import { windowedMarkdown } from "../syntax/windowed-parser";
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
  /** Spec timings captured before this row's measurement window was cleared. */
  specSummary: SpecSummary[];
  /** Fixture seed and the caret/window/mode that produced this row, so a slow
   *  row can be replayed as a structural test. */
  seed: number;
  replay: ReplayContext;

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
// Viewport + syntax-tree anchor resolution
// ---------------------------------------------------------------------------

const WIDGET_NODE_NAMES = new Set([
  "BlockMath",
  "InlineMath",
  "Table",
  "Image",
  "WikiLink",
  "EmbedMark",
]);

async function findSyntaxAnchor(
  view: EditorView,
  targetNames: Set<string>,
  fallbackPos: number,
): Promise<number> {
  const scrolled = await editorPerfDriver.scrollAnchorIntoView(
    view,
    fallbackPos,
  );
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
    return editorPerfDriver.scrollAnchorIntoView(view, found);
  }
  return scrolled;
}

async function resolveScenarioAnchor(
  view: EditorView,
  scenario: InteractionScenario,
): Promise<number> {
  if (scenario === "scroll-then-type") {
    return editorPerfDriver.scrollAnchorIntoView(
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

function stepEdit(
  view: EditorView,
  scenario: InteractionScenario,
  pos: number,
): number {
  // A syntax-tree anchor resolved against a document that has since been
  // replaced (the tree parses asynchronously) can point past the current doc.
  // Clamp to the live document before dispatching instead of throwing away the
  // remaining keystrokes with an invalid-change RangeError.
  const at = Math.max(0, Math.min(pos, view.state.doc.length));
  if (scenario === "delete-burst") {
    if (at < 1) return at;
    view.dispatch({
      changes: { from: at - 1, to: at },
      selection: { anchor: at - 1 },
      annotations: Transaction.userEvent.of("delete.backward"),
    });
    return at - 1;
  }
  const insert = scenario === "newline-enter" ? "\n" : "x";
  view.dispatch({
    changes: { from: at, insert },
    selection: { anchor: at + 1 },
    annotations: Transaction.userEvent.of("input.type"),
  });
  return at + 1;
}

/** A failed scenario still produces a row so the run has an auditable gap. */
function errorRow(
  opts: DeepBenchmarkOptions,
  profile: ContentProfile,
  scenario: InteractionScenario,
  sizeBytes: number,
  err: unknown,
  seed: number,
  replay: ReplayContext,
): DeepBenchmarkRow {
  return {
    variant: opts.variant,
    error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    profile,
    scenario,
    sizeBytes,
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
    specSummary: [],
    seed,
    replay,
    heapDeltaKB: null,
    domNodeDelta: null,
  };
}

/** A row from an archived report predates replay metadata; derive the head
 *  window it would have decorated and put the caret on the same node class the
 *  benchmark scenario resolves against. */
export function replayCaseForRow(
  row: Pick<DeepBenchmarkRow, "profile" | "sizeBytes" | "scenario" | "seed"> & {
    replay?: ReplayContext;
  },
): ReplayRowSource {
  const shared = {
    profile: row.profile,
    sizeBytes: row.sizeBytes,
    seed: row.seed,
    scenario: row.scenario,
  };
  if (row.replay) return { ...shared, ...row.replay };

  const doc = generateProfileDoc(row.profile, row.sizeBytes, row.seed);
  const window = { from: 0, to: Math.min(doc.length, 6000) };
  const state = EditorState.create({
    doc,
    extensions: [
      windowedMarkdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
    ],
  });
  let caret = Math.min(200, doc.length);
  syntaxTree(state).iterate({
    from: window.from,
    to: window.to,
    enter: (node) => {
      const wanted =
        row.scenario === "widget-adjacent"
          ? WIDGET_NODE_NAMES.has(node.name)
          : node.name === "Paragraph";
      if (!wanted) return true;
      caret = Math.min(node.from + 1, doc.length);
      return false;
    },
  });
  return { ...shared, caret, window, renderMode: "live" };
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

  const restoreMeasure = editorPerfDriver.instrumentRequestMeasure(view);

  const prevActive = editorBenchmarkState.active;
  editorBenchmarkState.active = true;

  try {
    if (opts.extensions) {
      view.setState(
        EditorState.create({ doc: originalDoc, extensions: opts.extensions }),
      );
    }

    for (const profile of profiles) {
      for (const size of sizes) {
        const doc = generateProfileDoc(profile, size, seed);
        setReplaySeed({ profile, sizeBytes: size, seed });
        const defaults = keystrokesForSize(size);
        const keystrokes = opts.keystrokes ?? defaults.keystrokes;
        const warmup = opts.warmup ?? defaults.warmup;

        for (const scenario of scenarios) {
          if (scenario === "scroll-then-type" && size < 1024 * 1024) continue;
          let replay = captureReplayContext(
            view.state,
            view.state.selection.main.anchor,
          );

          try {
            const t0 = performance.now();
            view.dispatch({
              changes: { from: 0, to: view.state.doc.length, insert: doc },
            });
            const setDocMs = performance.now() - t0;
            await editorPerfDriver.nextFrame();

            let pos = await resolveScenarioAnchor(view, scenario);
            if (scenario === "scroll-then-type") {
              await editorPerfDriver.nextFrame();
            }

            const resBefore = editorPerfDriver.captureResources(view);

            for (let i = 0; i < warmup; i++) {
              pos = stepEdit(view, scenario, pos);
              await editorPerfDriver.nextFrame();
            }

            replay = captureReplayContext(
              view.state,
              view.state.selection.main.anchor,
            );
            const timeoutsBefore = editorPerfDriver.getFrameTimeouts();
            editorPerfDriver.resetMeasureCount();
            resetRebuildStats();
            lens.reset();

            const dispatchSamples: number[] = [];
            const frameSamples: number[] = [];

            for (let i = 0; i < keystrokes; i++) {
              if (scenario === "delete-burst" && pos < 1) break;
              const s = performance.now();
              pos = stepEdit(view, scenario, pos);
              const dispatchMs = performance.now() - s;
              await editorPerfDriver.nextFrame();
              const frameMs = performance.now() - s;

              dispatchSamples.push(dispatchMs);
              frameSamples.push(frameMs);
            }

            const resAfter = editorPerfDriver.captureResources(view);
            const lensSnap = lens.snapshot();
            // Read the ledger while this row's window is still live: the next
            // scenario calls lens.reset() and the suite detaches on exit.
            const specSummary = lens.specSummary();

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

              dispatchP50Ms: editorPerfDriver.percentile(dispatchSamples, 0.5),
              dispatchP95Ms: editorPerfDriver.percentile(dispatchSamples, 0.95),
              dispatchMaxMs: dispatchSamples[dispatchSamples.length - 1] ?? 0,
              frameP50Ms: editorPerfDriver.percentile(frameSamples, 0.5),
              frameP95Ms: editorPerfDriver.percentile(frameSamples, 0.95),
              frameMaxMs: frameSamples[frameSamples.length - 1] ?? 0,
              frameTimeouts:
                editorPerfDriver.getFrameTimeouts() - timeoutsBefore,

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

              measuresPerKey: editorPerfDriver.getMeasureCount() / n,
              measureSites: { ...lensSnap.measures },
              specSummary,
              seed,
              replay,

              heapDeltaKB:
                resBefore.heapKB != null && resAfter.heapKB != null
                  ? resAfter.heapKB - resBefore.heapKB
                  : null,
              domNodeDelta: resAfter.domNodes - resBefore.domNodes,
            });
          } catch (err) {
            rows.push(errorRow(opts, profile, scenario, size, err, seed, replay));
          } finally {
            try {
              view.dispatch({
                changes: {
                  from: 0,
                  to: view.state.doc.length,
                  insert: originalDoc,
                },
                selection: {
                  anchor: Math.min(originalAnchor, originalDoc.length),
                },
              });
            } catch {
              editorPerfDriver.restoreEditorState(view, originalState);
            }
          }
        }
      }
    }
  } finally {
    restoreMeasure();
    setReplaySeed(null);
    if (!wasLensAttached) {
      lens.detach();
    }
    editorPerfDriver.restoreEditorState(view, originalState);
    editorBenchmarkState.active = prevActive;
  }

  return {
    rows,
    specSummary: mergeSpecSummaries(rows.map((r) => r.specSummary)),
  };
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
        ...errorRow(
          { ...opts, variant: variant.name },
          "heavy-mixed",
          "prose-type",
          0,
          err,
          opts.seed ?? 0x9e3779b9,
          captureReplayContext(view.state, view.state.selection.main.anchor),
        ),
      });
      editorPerfDriver.restoreEditorState(view, originalState);
    }
  }

  editorPerfDriver.restoreEditorState(view, originalState);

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
  lines.push(
    "## Timing Results",
    "",
    "- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.",
    "- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.",
    "",
  );
  lines.push(
    hasVariants
      ? "| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |"
      : "| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |",
  );
  lines.push(
    hasVariants
      ? "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
      : "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const r of result.rows) {
    if (r.error) {
      lines.push(`| ${r.variant ?? "?"} | **ERROR: ${r.error}** |`);
      continue;
    }
    const prefix = hasVariants ? `${r.variant ?? "?"} | ` : "";
    const note = editorPerfDriver.nearestRankReachesMax(r.samples, 0.95)
      ? `p95 = max (nearest-rank at n=${r.samples})`
      : "—";
    lines.push(
      `| ${prefix}${r.profile} | ${r.scenario} | ${(r.sizeBytes / 1024).toFixed(0)} | ${r.dispatchP50Ms.toFixed(2)} | ${r.dispatchP95Ms.toFixed(2)} | ${r.dispatchMaxMs.toFixed(2)} | ${r.frameP50Ms.toFixed(2)} | ${r.frameP95Ms.toFixed(2)} | ${r.frameMaxMs.toFixed(2)} | ${r.frameTimeouts} | ${r.samples} | ${note} |`,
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

  // --- Lens spec summary, attributed to the row that captured it ---
  const specEntries = result.rows
    .filter((r) => !r.error)
    .flatMap((r) => r.specSummary.map((s) => ({ row: r, spec: s })));
  if (specEntries.length > 0) {
    lines.push("## Top Widget Specs (by toDomMs, attributed to measurement row)", "");
    lines.push(
      hasVariants
        ? "| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |"
        : "| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |",
    );
    lines.push(
      hasVariants
        ? "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
        : "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    const top5 = specEntries
      .sort((a, b) => b.spec.toDomMs - a.spec.toDomMs)
      .slice(0, 5);
    for (const { row, spec } of top5) {
      const prefix = hasVariants ? `${row.variant ?? "?"} | ` : "";
      lines.push(
        `| ${prefix}${row.profile} | ${row.scenario} | ${(row.sizeBytes / 1024).toFixed(0)} | ${spec.specId} | ${spec.constructs} | ${spec.toDom} | ${spec.domUpdates} | ${spec.eqMisses} | ${spec.domBalance} | ${spec.toDomMs.toFixed(2)} | ${spec.avgToDomMs.toFixed(3)} |`,
      );
    }
    lines.push("");
  }

  // --- Verdict ---
  lines.push(
    "## Verdict",
    "",
    "- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.",
    "",
  );
  const valid = result.rows.filter((r) => !r.error);
  const over60 = valid.filter((r) => r.frameP95Ms > 16.67);
  const over120 = valid.filter(
    (r) => r.frameP95Ms > 8.33 && r.frameP95Ms <= 16.67,
  );
  const rankValue = (r: DeepBenchmarkRow) =>
    editorPerfDriver.nearestRankReachesMax(r.samples, 0.95)
      ? r.frameP50Ms
      : r.frameP95Ms;
  if (over60.length === 0) {
    lines.push("✅ All scenarios within 60fps frame budget (16.67ms).");
  } else {
    lines.push(`⚠️ ${over60.length} scenario(s) exceed 60fps frame budget:`);
    for (const r of [...over60].sort((a, b) => rankValue(b) - rankValue(a))) {
      const label = r.variant ? `${r.variant} ` : "";
      const tail = editorPerfDriver.nearestRankReachesMax(r.samples, 0.95)
        ? `p95 = max (nearest-rank at n=${r.samples})`
        : `p95 = ${r.frameP95Ms.toFixed(2)}ms`;
      lines.push(
        `  - ${label}${r.profile}/${r.scenario}@${(r.sizeBytes / 1024).toFixed(0)}KB: median = ${r.frameP50Ms.toFixed(2)}ms; ${tail}; raw max = ${r.frameMaxMs.toFixed(2)}ms`,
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
