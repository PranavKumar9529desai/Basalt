/**
 * Editor benchmark surface specs for `dev:bench:all` (ADR-045).
 *
 * Wraps the deep typing benchmark, layout probe, and extension-isolation
 * benchmark as `DirectSpec` entries so a single `Run All Surface Benchmarks`
 * execution covers editor keystroke/layout performance alongside UI surfaces
 * and rolls every result into `benchmarks-summary.md`.
 */
import type { DirectSpec, StatRow } from "@workspace/benchmarks";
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
      n: r.samples,
      meanMs: r.frameP50Ms,
      p50Ms: r.frameP50Ms,
      p95Ms: r.frameP95Ms,
      maxMs: r.frameMaxMs,
      budgetMs: EDITOR_FRAME_BUDGET_MS,
      note: `dispatch p95=${r.dispatchP95Ms.toFixed(2)}ms, builds=${r.buildsPerKey.toFixed(2)}, measures=${r.measuresPerKey.toFixed(2)}`,
    };
  });
}

/**
 * Map `LayoutProbeRow[]` into standard `StatRow[]` for `benchmarks-summary.md`.
 */
export function layoutRowsToStatRows(rows: LayoutProbeRow[]): StatRow[] {
  return rows.map((r) => ({
    tier: formatSizeTier(r.sizeBytes),
    phase: `layout:${r.shape}`,
    n: r.samples,
    meanMs: r.frameP50Ms,
    p50Ms: r.frameP50Ms,
    p95Ms: r.frameP95Ms,
    maxMs: r.frameP95Ms,
    budgetMs: EDITOR_FRAME_BUDGET_MS,
    note: `dispatch p95=${r.dispatchP95Ms.toFixed(2)}ms, measures/key=${r.measuresPerKeystroke.toFixed(2)}`,
  }));
}

/** Run the deep typing benchmark, format its report, and write `editor-benchmark.md`. */
export async function runAndWriteTypingReport(
  view: EditorView,
  opts?: DeepBenchmarkOptions,
): Promise<{ result: DeepBenchmarkResult; path: string }> {
  const override =
    opts ??
    (window as unknown as { __deepBenchOpts?: DeepBenchmarkOptions })
      .__deepBenchOpts;
  const result = await runDefaultDeepBenchmark(view, override);
  const md = formatDeepBenchmarkReport(
    "Editor deep benchmark — full extension stack",
    result,
  );
  const path = await writeReport("editor-benchmark.md", md);
  return { result, path };
}

/** Run the layout probe, format its report, and write `editor-benchmark-layout.md`. */
export async function runAndWriteLayoutReport(
  view: EditorView,
): Promise<{ rows: LayoutProbeRow[]; path: string; measures: number }> {
  const opts = (window as unknown as { __probeOpts?: LayoutProbeOptions })
    .__probeOpts;
  const rows = await runLayoutProbe(view, opts);
  const md = formatLayoutReport(
    "Editor layout probe — dispatch vs frame, by content shape",
    rows,
  );
  const path = await writeReport("editor-benchmark-layout.md", md);
  return { rows, path, measures: getMeasureCount() };
}

/** Run the extension-isolation benchmark and write `editor-benchmark-isolation.md`. */
export async function runAndWriteIsolationReport(
  view: EditorView,
  controller: ActiveController,
): Promise<{ result: DeepBenchmarkResult; path: string }> {
  const variants = await buildIsolationVariants(controller);
  const result = await runDeepIsolationBenchmark(view, variants, {
    profiles: ["heavy-mixed"],
    sizes: [100 * 1024, 1024 * 1024],
    scenarios: ["prose-type"],
  });
  const md = formatDeepBenchmarkReport(
    "Editor typing benchmark — extension isolation (heavy-mixed)",
    result,
  );
  const path = await writeReport("editor-benchmark-isolation.md", md);
  return { result, path };
}

async function waitForEditorReady(timeoutMs = 5000): Promise<{
  view: EditorView;
  controller: ActiveController;
}> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() <= deadline) {
    const view = getActiveView();
    const controller = resolveActiveController();
    if (view && controller) return { view, controller };
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("Editor view did not mount in time for benchmark");
}

async function withBenchEditor<T>(
  fn: (view: EditorView, controller: ActiveController) => Promise<T>,
): Promise<T> {
  const path = await benchServices.openFixtureTab(
    "bench-editor-scratch.md",
    "# Editor Benchmark\n",
  );
  try {
    const { view, controller } = await waitForEditorReady();
    return await fn(view, controller);
  } finally {
    await benchServices.deleteFixtureTab(path).catch(() => {});
  }
}

export const editorTypingBenchSpec: DirectSpec = {
  run: () =>
    withBenchEditor(async (view) => {
      const override = (
        window as unknown as { __deepBenchOpts?: DeepBenchmarkOptions }
      ).__deepBenchOpts;
      const opts: DeepBenchmarkOptions = override ?? {
        profiles: ["heavy-mixed"],
        sizes: [10 * 1024, 100 * 1024],
        scenarios: ["prose-type", "delete-burst"],
      };
      const { result } = await runAndWriteTypingReport(view, opts);
      return {
        rows: deepRowsToStatRows(result.rows),
        notes: [
          "Preset: heavy-mixed @ 10KB/100KB (prose-type, delete-burst); full matrix via dev:editor-benchmark",
        ],
      };
    }),
};

export const editorLayoutBenchSpec: DirectSpec = {
  run: () =>
    withBenchEditor(async (view) => {
      const { rows, measures } = await runAndWriteLayoutReport(view);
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
      return {
        rows: deepRowsToStatRows(result.rows),
      };
    }),
};
