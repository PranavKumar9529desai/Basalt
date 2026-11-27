import { afterEach, describe, expect, it } from "vitest";
import { EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src";
import {
  formatDeepBenchmarkReport,
  runDeepBenchmark,
} from "../../src/perf/deep-benchmark";
import { rebuildStats } from "../../src/perf/rebuild-stats";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () =>
    ({
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

let activeView: EditorView | null = null;
let container: HTMLDivElement | null = null;

function createMountedView(): EditorView {
  container = document.createElement("div");
  document.body.appendChild(container);
  const g = createEditorExtensionGroups({
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    parseFrontmatter: async () => ({
      frontmatter: null,
      bodyOffset: 0,
    }),
    runQuery: async () => ({ columns: [], rows: [] }),
  });
  activeView = new EditorView({
    state: EditorState.create({
      doc: "# Initial\n\nSome initial text.",
      extensions: [
        ...g.base,
        ...g.syntax,
        ...g.input,
        ...g.livePreview,
        ...g.links,
        ...g.blockWidgets,
      ],
    }),
    parent: container,
  });
  return activeView;
}

afterEach(() => {
  activeView?.destroy();
  activeView = null;
  container?.remove();
  container = null;
});

describe("runDeepBenchmark", () => {
  it("records finite frame >= dispatch timings and rebuildStats per keystroke", async () => {
    const view = createMountedView();
    const res = await runDeepBenchmark(view, {
      profiles: ["heavy-mixed"],
      sizes: [4 * 1024],
      scenarios: ["prose-type", "widget-adjacent"],
      keystrokes: 4,
      warmup: 1,
    });

    expect(res.rows).toHaveLength(2);
    for (const row of res.rows) {
      expect(row.samples).toBe(4);
      expect(Number.isFinite(row.dispatchP50Ms)).toBe(true);
      expect(Number.isFinite(row.frameP95Ms)).toBe(true);
      expect(row.frameP95Ms).toBeGreaterThanOrEqual(row.dispatchP95Ms);
      expect(row.buildsPerKey).toBeGreaterThan(0);
      expect(row.nodesPerKey).toBeGreaterThan(0);
      expect(row.docBytesPerKey).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.docBytesPerKey)).toBe(true);
      expect(row.domNodeDelta).not.toBeNull();
    }

    // Restores original document afterwards
    expect(view.state.doc.toString()).toBe("# Initial\n\nSome initial text.");

    // Formatting produces valid Markdown with expected sections
    const md = formatDeepBenchmarkReport("Test Deep Benchmark", res);
    expect(md).toContain("## Timing Results");
    expect(md).toContain("## Structural Telemetry");
    expect(md).toContain("## Resource Deltas");
    expect(md).toContain("## Verdict");
    expect(md).not.toContain("NaN");
  }, 30_000);

  it("records a failing scenario as an error row and keeps the remaining tiers", async () => {
    const view = createMountedView();
    // A scenario that cannot resolve its anchor is contained: an explicit
    // error row, the document restored, and the next tier still measured.
    let failOnce = true;
    const origDispatch = view.dispatch.bind(view);
    type DispatchArgs = [Transaction | readonly Transaction[] | TransactionSpec];
    (view as unknown as { dispatch: EditorView["dispatch"] }).dispatch = (
      ...args: DispatchArgs
    ) => {
      const spec = args[0];
      const changes =
        spec && typeof spec === "object" && !Array.isArray(spec)
          ? (spec as TransactionSpec).changes
          : undefined;
      const insert =
        changes && typeof changes === "object" && !Array.isArray(changes)
          ? (changes as { insert?: unknown }).insert
          : undefined;
      if (failOnce && typeof insert === "string" && insert.length > 100) {
        failOnce = false;
        throw new Error("injected scenario failure");
      }
      return origDispatch(args[0] as TransactionSpec);
    };

    const res = await runDeepBenchmark(view, {
      profiles: ["heavy-mixed"],
      sizes: [2048, 4096],
      scenarios: ["prose-type"],
      keystrokes: 1,
      warmup: 0,
    });

    // The first tier failed before any keystroke; the second still ran.
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].error).toContain("injected scenario failure");
    expect(res.rows[0].sizeBytes).toBe(2048);
    expect(res.rows[1].error).toBeUndefined();
    expect(res.rows[1].sizeBytes).toBe(4096);
    expect(res.rows[1].samples).toBe(1);
    expect(view.state.doc.toString()).toBe("# Initial\n\nSome initial text.");
  }, 30_000);

  it("resets rebuildStats cleanly between scenarios", async () => {
    rebuildStats.builds = 999;
    rebuildStats.eqHits = 888;

    const view = createMountedView();
    const res = await runDeepBenchmark(view, {
      profiles: ["math-physics-storm"],
      sizes: [4 * 1024],
      scenarios: ["prose-type"],
      keystrokes: 2,
      warmup: 1,
    });

    expect(res.rows[0].buildsPerKey).toBeLessThan(100);
    expect(res.rows[0].eqHitsPerKey).toBeLessThan(100);
  }, 30_000);
});
