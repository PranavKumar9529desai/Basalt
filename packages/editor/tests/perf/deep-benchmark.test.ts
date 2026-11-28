import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src";
import {
  formatDeepBenchmarkReport,
  replayCaseForRow,
  runDeepBenchmark,
  type DeepBenchmarkResult,
  type DeepBenchmarkRow,
} from "../../src/perf/deep-benchmark";
import { editorPerfDriver } from "../../src/perf/editor-perf-driver";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";
import { rebuildPreview } from "../../src/preview/live-preview";
import { formatReplayFixtureFromRow } from "../../src/perf/lens/replay";
import { specRow } from "../_helpers/spec-summary";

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

// Cached preview decorations map ordinary prose edits instead of rebuilding,
// so no rebuild is guaranteed inside a measurement window. Trigger the real
// rebuild effect once when the ledger is empty: the counter stays a real build
// from the production pipeline and every threshold (buildsPerKey > 0 included)
// is left untouched. This removes the dependence on a deferred macrotask
// winning a race against the rAF-paced frame under 4-worker contention.
beforeEach(() => {
  const realNextFrame = editorPerfDriver.nextFrame;
  vi.spyOn(editorPerfDriver, "nextFrame").mockImplementation(async () => {
    await realNextFrame();
    if (rebuildStats.builds === 0) {
      activeView?.dispatch({ effects: rebuildPreview.of(null) });
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  activeView?.destroy();
  activeView = null;
  container?.remove();
  container = null;
});

describe("runDeepBenchmark", () => {
  it("records finite frame >= dispatch timings and rebuildStats per keystroke", async () => {
    resetRebuildStats();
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

  it("carries the replay case on every measured row", async () => {
    const view = createMountedView();
    const res = await runDeepBenchmark(view, {
      profiles: ["heavy-mixed"],
      sizes: [4 * 1024],
      scenarios: ["widget-adjacent"],
      seed: 0x1234,
      keystrokes: 1,
      warmup: 0,
    });

    const [row] = res.rows;
    expect(row.seed).toBe(0x1234);
    expect(row.replay.renderMode).toBe("live");
    expect(row.replay.caret).toBeGreaterThan(0);
    expect(row.replay.window.to).toBeGreaterThan(row.replay.window.from);
    expect(row.replay.caret).toBeLessThanOrEqual(row.replay.window.to);
    expect(row.replay.window.to - row.replay.window.from).toBeLessThanOrEqual(6000);
  }, 30_000);

  it("generates a structural replay fixture from a benchmark row", () => {
    const row = rowsWithDistinctSpecs().rows[1];
    const replayCase = replayCaseForRow(row);
    expect(replayCase).toEqual({
      profile: row.profile,
      sizeBytes: row.sizeBytes,
      seed: row.seed,
      scenario: row.scenario,
      ...row.replay,
    });

    const source = formatReplayFixtureFromRow("slow row", replayCase);
    expect(source).toContain('"seed"');
    expect(source).toContain('"caret": 80');
    expect(source).toContain('"window"');
    expect(source).toContain('"renderMode": "live"');
    expect(source).toContain("rebuildStats.nodesVisited");
  });

  it("keeps a distinct spec summary on every measured row", async () => {
    const view = createMountedView();
    const res = await runDeepBenchmark(view, {
      profiles: ["heavy-mixed"],
      sizes: [4 * 1024],
      scenarios: ["prose-type", "widget-adjacent"],
      keystrokes: 2,
      warmup: 0,
    });

    expect(res.rows).toHaveLength(2);
    for (const row of res.rows) {
      expect(Array.isArray(row.specSummary)).toBe(true);
    }
    expect(res.rows[0].specSummary).not.toBe(res.rows[1].specSummary);
  }, 30_000);
});

/** Two rows whose spec timings differ, with no end-of-suite ledger read. */
function rowsWithDistinctSpecs(): DeepBenchmarkResult {
  const base: Omit<DeepBenchmarkRow, "scenario" | "specSummary"> = {
    profile: "heavy-mixed",
    sizeBytes: 4 * 1024,
    setDocMs: 0,
    samples: 15,
    dispatchP50Ms: 1,
    dispatchP95Ms: 2,
    dispatchMaxMs: 2,
    frameP50Ms: 3,
    frameP95Ms: 4,
    frameMaxMs: 4,
    frameTimeouts: 0,
    buildsPerKey: 1,
    rangesPerKey: 1,
    widgetRangesPerKey: 0,
    nodesPerKey: 1,
    docBytesPerKey: 1,
    widgetsPerKey: 1,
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
    seed: 0x9e3779b9,
    replay: {
      caret: 80,
      window: { from: 0, to: 1200 },
      renderMode: "live",
    },
    heapDeltaKB: null,
    domNodeDelta: 0,
  };
  return {
    rows: [
      {
        ...base,
        scenario: "prose-type",
        specSummary: [specRow("table-block", 12)],
      },
      {
        ...base,
        scenario: "widget-adjacent",
        specSummary: [specRow("media", 40)],
      },
    ],
    specSummary: [],
  };
}

describe("deep benchmark spec attribution and labels", () => {
  it("reports each spec under the tier that measured it", () => {
    const md = formatDeepBenchmarkReport("Synthetic", rowsWithDistinctSpecs());

    expect(md).toContain("| heavy-mixed | prose-type | 4 | table-block");
    expect(md).toContain("| heavy-mixed | widget-adjacent | 4 | media");
    expect(md).toContain("12.00");
    expect(md).toContain("40.00");
  });

  it("publishes sample count and raw max, naming nearest-rank tails", () => {
    const md = formatDeepBenchmarkReport("Synthetic", rowsWithDistinctSpecs());
    const timing = md.split("## Structural Telemetry")[0];

    expect(timing).toContain("| frame p95 | frame max (raw) | timeouts | samples |");
    expect(timing).toContain(
      "| 3.00 | 4.00 | 4.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |",
    );
  });

  it("ranks the verdict by median where p95 collapses to the max sample", () => {
    const result = rowsWithDistinctSpecs();
    result.rows[0].frameP50Ms = 30;
    result.rows[0].frameP95Ms = 1000;
    result.rows[0].frameMaxMs = 1000;
    result.rows[1].frameP50Ms = 20;
    result.rows[1].frameP95Ms = 9000;
    result.rows[1].frameMaxMs = 9000;

    const verdict = formatDeepBenchmarkReport("Synthetic", result).split(
      "## Verdict",
    )[1];

    expect(verdict.indexOf("prose-type")).toBeLessThan(
      verdict.indexOf("widget-adjacent"),
    );
    expect(verdict).toContain("median = 30.00ms");
    expect(verdict).toContain("raw max = 9000.00ms");
    expect(verdict).toContain("p95 = max (nearest-rank at n=15)");
  });
});
