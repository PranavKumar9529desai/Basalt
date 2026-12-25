/**
 * Editor benchmark surface specs for `dev:bench:all` (ADR-045).
 *
 * Wraps the deep typing benchmark, layout probe, and extension-isolation
 * benchmark as `DirectSpec` entries so a single `Run All Surface Benchmarks`
 * execution covers editor keystroke/layout performance alongside UI surfaces
 * and rolls every result into `benchmarks-summary.md`.
 */
import { formatBenchmarkReport } from "@workspace/benchmarks/format";
import type { DirectSpec } from "@workspace/benchmarks/spec";
import type { StatRow } from "@workspace/benchmarks/harness";
import { settle } from "@workspace/ui/components/benchmarkTiming";
import type { EditorView } from "@codemirror/view";
import {
  formatDeepBenchmarkReport,
  runDeepIsolationBenchmark,
  runDefaultDeepBenchmark,
  type DeepBenchmarkOptions,
  type DeepBenchmarkResult,
  type DeepBenchmarkRow,
} from "@workspace/editor/deep-benchmark";
import {
  formatLayoutReport,
  getMeasureCount,
  runLayoutProbe,
  type LayoutProbeOptions,
  type LayoutProbeRow,
} from "@workspace/editor/layout-probe";
import { resolveActiveController } from "../actions/activeEditor";
import { getActiveView } from "../commands/editorCommandContext";
import { benchServices, writeReport } from "./services";

type ActiveController = NonNullable<ReturnType<typeof resolveActiveController>>;

const EDITOR_FRAME_BUDGET_MS = 16.67;

/**
 * Surface ids whose DirectSpec writes its own unified report. The suite runner
 * leaves these untouched instead of writing a summary-only `bench-<id>.md`.
 */
export const EDITOR_BENCH_REPORTS: ReadonlySet<string> = new Set([
  "editor-typing",
  "editor-layout",
  "editor-isolation",
]);

/**
 * Keep the deep structural/probe detail and the summary rows in one file: the
 * companion `editor-benchmark*.md` reports used to drift from the numbers
 * folded into `benchmarks-summary.md`.
 */
export function formatEditorReport(
  detail: string,
  title: string,
  rows: StatRow[],
  notes: string[] = [],
): string {
  return [
    detail.trimEnd(),
    "",
    "---",
    "",
    formatBenchmarkReport(`${title} — summary rows`, rows, notes).trimEnd(),
    "",
  ].join("\n");
}

/**
 * Build progressive CodeMirror extension groups for extension-isolation
 * benchmarks so regressions can be attributed to a specific group.
 */
export async function buildIsolationVariants(controller: ActiveController) {
  const { createEditorExtensionGroups } = await import("@workspace/editor");
  const g = createEditorExtensionGroups({
    onFetchLinks: controller.io.onFetchLinks,
    onFetchTags: controller.io.onFetchTags,
    onOpenLink: controller.handleOpenLink,
    parseFrontmatter: controller.io.parseFrontmatter,
    runQuery: controller.io.runQuery,
  });
  return [
    { name: "base", extensions: g.base },
    { name: "+syntax", extensions: [...g.base, ...g.syntax] },
    { name: "+input", extensions: [...g.base, ...g.input] },
    { name: "+live-preview", extensions: [...g.base, ...g.livePreview] },
    { name: "+suggestions", extensions: [...g.base, ...g.suggestions] },
    { name: "+links", extensions: [...g.base, ...g.links] },
    { name: "+block-widgets", extensions: [...g.base, ...g.blockWidgets] },
    {
      name: "full",
      extensions: [
        ...g.base,
        ...g.syntax,
        ...g.input,
        ...g.livePreview,
        ...g.suggestions,
        ...g.links,
        ...g.blockWidgets,
      ],
    },
  ];
}

function formatSizeTier(sizeBytes: number): string {
  return sizeBytes >= 1024 * 1024
    ? `${(sizeBytes / (1024 * 1024)).toFixed(0)}MB`
    : `${(sizeBytes / 1024).toFixed(0)}KB`;
}

/**
 * Map `DeepBenchmarkRow[]` into standard `StatRow[]` for `benchmarks-summary.md`
 * using frame timing (dispatch + next frame) against the 16.67ms budget.
 */
export function deepRowsToStatRows(rows: DeepBenchmarkRow[]): StatRow[] {
  return rows.map((r) => {
    const tierPrefix = r.variant ? `${r.variant}:` : `${r.profile}:`;
    const tier = `${tierPrefix}${formatSizeTier(r.sizeBytes)}`;
    if (r.error) {
      return {
        tier,
        phase: r.scenario,
        kind: "interaction",
        n: 0,
        meanMs: 0,
        p50Ms: 0,
        p95Ms: 0,
        maxMs: 0,
        failed: true,
        budgetMs: EDITOR_FRAME_BUDGET_MS,
        note: `ERROR: ${r.error}`,
      };
    }
    return {
      tier,
      phase: r.scenario,
      kind: "interaction",
      n: r.samples,
      meanMs: r.frameP50Ms,
      p50Ms: r.frameP50Ms,
      p95Ms: r.frameP95Ms,
      maxMs: r.frameMaxMs,
      budgetMs: EDITOR_FRAME_BUDGET_MS,
      note: `dispatch p95=${r.dispatchP95Ms.toFixed(2)}ms, frame p95=${r.frameP95Ms.toFixed(2)}ms, builds/key=${r.buildsPerKey.toFixed(2)}, ranges/key=${r.rangesPerKey.toFixed(1)}, docBytes/key=${r.docBytesPerKey.toFixed(0)}, measures/key=${r.measuresPerKey.toFixed(2)}`,
    };
  });
}

/**
 * State repeated 25k `editor-isolation` runs as observed min–max ranges for
 * the metrics a Stage 1 verdict needs. A single run is one sample, not a
 * spread; gate verdicts stay in the harness rather than in this table.
 */
export function formatIsolationRunRanges(
  results: readonly DeepBenchmarkResult[],
): string {
  const groups = new Map<string, DeepBenchmarkRow[]>();
  for (const result of results) {
    for (const row of result.rows) {
      if (row.error) continue;
      const tier = `${row.variant ? `${row.variant}:` : `${row.profile}:`}${formatSizeTier(row.sizeBytes)}`;
      const key = `${tier}|${row.scenario}`;
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
  }
  const range = (values: number[], digits: number) => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const fmt = (value: number) => value.toFixed(digits);
    return low === high ? fmt(low) : `${fmt(low)}–${fmt(high)}`;
  };
  const lines = [
    "# Editor isolation — ranges across runs",
    "",
    `- runs: ${results.length}`,
    "- Observed min–max per tier and phase; gate verdicts come from the harness, not this table.",
    "",
    "| tier | phase | runs | dispatch p95 (ms) | frame p95 (ms) | builds/key | ranges/key | docBytes/key |",
    "| --- | --- | ---: | --- | --- | --- | --- | --- |",
  ];
  for (const [key, rows] of groups) {
    const separator = key.indexOf("|");
    const tier = key.slice(0, separator);
    const phase = key.slice(separator + 1);
    lines.push(
      `| ${tier} | ${phase} | ${rows.length} | ${range(
        rows.map((r) => r.dispatchP95Ms),
        2,
      )} | ${range(
        rows.map((r) => r.frameP95Ms),
        2,
      )} | ${range(
        rows.map((r) => r.buildsPerKey),
        2,
      )} | ${range(
        rows.map((r) => r.rangesPerKey),
        1,
      )} | ${range(
        rows.map((r) => r.docBytesPerKey),
        0,
      )} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Map `LayoutProbeRow[]` into standard `StatRow[]` for `benchmarks-summary.md`.
 */
export function layoutRowsToStatRows(rows: LayoutProbeRow[]): StatRow[] {
  return rows.map((r) => ({
    tier: formatSizeTier(r.sizeBytes),
    phase: `layout:${r.shape}`,
    kind: "interaction",
    n: r.samples,
    meanMs: r.frameP50Ms,
    p50Ms: r.frameP50Ms,
    p95Ms: r.frameP95Ms,
    maxMs: r.frameP95Ms,
    budgetMs: EDITOR_FRAME_BUDGET_MS,
    note: `dispatch p95=${r.dispatchP95Ms.toFixed(2)}ms, measures/key=${r.measuresPerKeystroke.toFixed(2)}`,
  }));
}

/** Run the deep typing benchmark and write the unified `bench-editor-typing.md`. */
export async function runAndWriteTypingReport(
  view: EditorView,
  opts?: DeepBenchmarkOptions,
  notes: string[] = [],
): Promise<{ result: DeepBenchmarkResult; path: string }> {
  const override =
    opts ??
    (window as unknown as { __deepBenchOpts?: DeepBenchmarkOptions })
      .__deepBenchOpts;
  const result = await runDefaultDeepBenchmark(view, override);
  const md = formatEditorReport(
    formatDeepBenchmarkReport(
      "Editor deep benchmark — full extension stack",
      result,
    ),
    "Editor typing",
    deepRowsToStatRows(result.rows),
    notes,
  );
  const path = await writeReport("bench-editor-typing.md", md);
  return { result, path };
}

/** Run the layout probe and write the unified `bench-editor-layout.md`. */
export async function runAndWriteLayoutReport(
  view: EditorView,
  notes: string[] = [],
  override?: LayoutProbeOptions,
): Promise<{ rows: LayoutProbeRow[]; path: string; measures: number }> {
  const opts =
    override ??
    (window as unknown as { __probeOpts?: LayoutProbeOptions }).__probeOpts;
  const rows = await runLayoutProbe(view, opts);
  const measures = getMeasureCount();
  const md = formatEditorReport(
    formatLayoutReport(
      "Editor layout probe — dispatch vs frame, by content shape",
      rows,
    ),
    "Editor layout",
    layoutRowsToStatRows(rows),
    [...notes, `Total requestMeasure count: ${measures}`],
  );
  const path = await writeReport("bench-editor-layout.md", md);
  return { rows, path, measures };
}

/** Run the extension-isolation benchmark and write `bench-editor-isolation.md`. */
export async function runAndWriteIsolationReport(
  view: EditorView,
  controller: ActiveController,
  notes: string[] = [],
): Promise<{ result: DeepBenchmarkResult; path: string }> {
  const variants = await buildIsolationVariants(controller);
  const result = await runDeepIsolationBenchmark(view, variants, {
    profiles: ["heavy-mixed"],
    sizes: [100 * 1024, 1024 * 1024],
    scenarios: ["prose-type"],
  });
  const md = formatEditorReport(
    formatDeepBenchmarkReport(
      "Editor typing benchmark — extension isolation (heavy-mixed)",
      result,
    ),
    "Editor isolation",
    deepRowsToStatRows(result.rows),
    notes,
  );
  const path = await writeReport("bench-editor-isolation.md", md);
  return { result, path };
}

/**
 * Resolve only once the active controller has actually applied the fixture
 * document to a laid-out view. `showTab` reads and frontmatter parsing are
 * async and its load token can cancel a stale read, so a mounted view alone is
 * not a readiness signal.
 */
export async function waitForBenchEditorReady(
  path: string,
  timeoutMs = 10_000,
): Promise<{ view: EditorView; controller: ActiveController }> {
  const deadline = performance.now() + timeoutMs;
  const patched = new Map<ActiveController, ((path: string) => void) | undefined>();
  let wake: (() => void) | undefined;
  const signalReady = () => {
    const resolve = wake;
    wake = undefined;
    resolve?.();
  };
  const waitForSignal = () =>
    new Promise<void>((resolve) => {
      wake = resolve;
      setTimeout(() => {
        if (wake === resolve) {
          wake = undefined;
          resolve();
        }
      }, 25);
    });

  try {
    while (performance.now() <= deadline) {
      const view = getActiveView();
      const controller = resolveActiveController();
      if (view && controller) {
        if (!patched.has(controller)) {
          const previous = controller.onDocumentReady;
          patched.set(controller, previous);
          controller.onDocumentReady = (readyPath) => {
            previous?.(readyPath);
            signalReady();
          };
        }
        if (
          controller.getAppliedDocPath() === path &&
          view.scrollDOM.clientHeight > 0
        ) {
          // A settled frame after the geometry check closes the race where a
          // newer showTab swaps the document mid-probe setup.
          await settle();
          const stableView = getActiveView();
          const stableController = resolveActiveController();
          if (
            stableView === view &&
            stableController === controller &&
            controller.getAppliedDocPath() === path &&
            view.scrollDOM.clientHeight > 0
          ) {
            return { view, controller };
          }
        }
      }
      await waitForSignal();
    }
  } finally {
    for (const [controller, previous] of patched) {
      controller.onDocumentReady = previous;
    }
  }
  throw new Error(`Bench editor ${path} did not become ready in time`);
}

async function withBenchEditor<T>(
  fn: (view: EditorView, controller: ActiveController) => Promise<T>,
): Promise<T> {
  const path = await benchServices.openFixtureTab(
    "bench-editor-scratch.md",
    "# Editor Benchmark\n",
  );
  try {
    const { view, controller } = await waitForBenchEditorReady(path);
    return await fn(view, controller);
  } finally {
    await benchServices.deleteFixtureTab(path).catch(() => {});
  }
}

export const editorTypingBenchSpec: DirectSpec = {
  timeoutMs: 240_000,
  run: () =>
    withBenchEditor(async (view) => {
      const override = (
        window as unknown as { __deepBenchOpts?: DeepBenchmarkOptions }
      ).__deepBenchOpts;
      const opts: DeepBenchmarkOptions = override ?? {
        profiles: ["heavy-mixed"],
        sizes: [10 * 1024, 100 * 1024, 1024 * 1024],
        scenarios: ["prose-type", "widget-adjacent", "delete-burst"],
        // The 1MB tier is the slow one; bound keystrokes everywhere so
        // dev:bench:all finishes while the full sweep stays on the standalone
        // dev:editor-benchmark command.
        keystrokes: 15,
        warmup: 3,
      };
      const notes = [
        "Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark",
      ];
      const { result } = await runAndWriteTypingReport(view, opts, notes);
      return { rows: deepRowsToStatRows(result.rows), notes };
    }),
};

export const editorLayoutBenchSpec: DirectSpec = {
  timeoutMs: 240_000,
  run: () =>
    withBenchEditor(async (view) => {
      // Bound the sweep so the DirectSpec fits the suite watchdog; the full
      // 4×4×40 matrix stays on the standalone dev:editor-benchmark-layout.
      const opts: LayoutProbeOptions = {
        sizes: [10 * 1024, 100 * 1024, 1024 * 1024],
        shapes: ["prose", "mixed", "blocks"],
        keystrokes: 6,
        warmup: 2,
      };
      const { rows, measures } = await runAndWriteLayoutReport(
        view,
        [
          "Preset: prose/mixed/blocks @ 10KB/100KB/1MB, 6 keys; full matrix via dev:editor-benchmark-layout",
        ],
        opts,
      );
      return {
        rows: layoutRowsToStatRows(rows),
        notes: [`Total requestMeasure count: ${measures}`],
      };
    }),
};

export const editorIsolationBenchSpec: DirectSpec = {
  run: () =>
    withBenchEditor(async (view, controller) => {
      const { result } = await runAndWriteIsolationReport(view, controller);
      return { rows: deepRowsToStatRows(result.rows) };
    }),
};
