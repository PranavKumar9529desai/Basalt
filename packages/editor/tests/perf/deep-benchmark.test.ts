import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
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
