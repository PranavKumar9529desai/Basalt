import { beforeEach, describe, expect, it, vi } from "vitest";
import { getBenchmarks } from "@workspace/benchmarks";
import type { DeepBenchmarkRow } from "@workspace/editor/deep-benchmark";
import type { LayoutProbeRow } from "@workspace/editor/layout-probe";
import {
  deepRowsToStatRows,
  formatEditorReport,
  formatIsolationRunRanges,
  layoutRowsToStatRows,
  waitForBenchEditorReady,
} from "./editorBench";
import { registerBenchmarkEntries } from "./registrations";

const { getActiveViewMock, resolveControllerMock, settleMock } = vi.hoisted(
  () => ({
    getActiveViewMock: vi.fn(),
    resolveControllerMock: vi.fn(),
    settleMock: vi.fn(),
  }),
);
vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: resolveControllerMock,
}));
vi.mock("../commands/editorCommandContext", () => ({
  getActiveView: getActiveViewMock,
}));
vi.mock("@workspace/ui/components/benchmarkTiming", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/ui/components/benchmarkTiming")>()),
  settle: settleMock,
}));

function makeDeepRow(
  overrides: Partial<DeepBenchmarkRow> = {},
): DeepBenchmarkRow {
  return {
    profile: "heavy-mixed",
    scenario: "prose-type",
    sizeBytes: 100 * 1024,
    setDocMs: 12.5,
    samples: 20,
    dispatchP50Ms: 2.1,
    dispatchP95Ms: 3.4,
    dispatchMaxMs: 4.0,
    frameP50Ms: 8.5,
    frameP95Ms: 14.2,
    frameMaxMs: 16.1,
    frameTimeouts: 0,
    buildsPerKey: 1.0,
    rangesPerKey: 120,
    widgetRangesPerKey: 4,
    nodesPerKey: 300,
    docBytesPerKey: 102400,
    widgetsPerKey: 4,
    toDomPerKey: 0.2,
    eqHitsPerKey: 3.8,
    eqMissesPerKey: 0.2,
    widgetDomReuse: 0.95,
    widgetEqHitRate: 0.95,
    measuresPerKey: 0.5,
    measureSites: {
      "block-controller": 0,
      "embed-media": 0,
      capabilities: 0,
    },
    specSummary: [],
    seed: 0x9e3779b9,
    replay: {
      caret: 80,
      window: { from: 0, to: 1200 },
      renderMode: "live",
    },
    heapDeltaKB: null,
    domNodeDelta: null,
    ...overrides,
  };
}

describe("editorBench stat row mappers", () => {
  it("maps deep benchmark rows with profile and variant tiers", () => {
    const rows = deepRowsToStatRows([
      makeDeepRow({ sizeBytes: 10 * 1024, scenario: "prose-type" }),
      makeDeepRow({
        variant: "+live-preview",
        sizeBytes: 1024 * 1024,
        frameP95Ms: 21.5,
      }),
      makeDeepRow({
        variant: "broken",
        sizeBytes: 1024 * 1024,
        error: "Error: boom",
      }),
    ]);

    expect(rows[0]).toMatchObject({
      tier: "heavy-mixed:10KB",
      phase: "prose-type",
      n: 20,
      p50Ms: 8.5,
      p95Ms: 14.2,
      maxMs: 16.1,
      budgetMs: 16.67,
    });
    expect(rows[1]).toMatchObject({
      tier: "+live-preview:1MB",
      phase: "prose-type",
      p95Ms: 21.5,
      budgetMs: 16.67,
    });
    expect(rows[2]).toMatchObject({
      tier: "broken:1MB",
      n: 0,
      p95Ms: 0,
      failed: true,
      budgetMs: 16.67,
      note: "ERROR: Error: boom",
    });
    expect(rows[0]?.note).toBe(
      "dispatch p95=3.40ms, frame p95=14.20ms, builds/key=1.00, ranges/key=120.0, docBytes/key=102400, measures/key=0.50",
    );
  });

  it("maps layout probe rows to StatRow entries", () => {
    const input: LayoutProbeRow[] = [
      {
        shape: "blocks",
        sizeBytes: 100 * 1024,
        samples: 20,
        dispatchP50Ms: 2.0,
        dispatchP95Ms: 3.1,
        frameP50Ms: 10.2,
        frameP95Ms: 15.8,
        measuresPerKeystroke: 1.5,
        buildsPerKeystroke: 1,
        nodesPerKeystroke: 250,
        docBytesPerKeystroke: 102400,
        sanitizePerKeystroke: 0,
        widgetsPerKeystroke: 4,
        toDomPerKeystroke: 0,
        widgetDomReuse: 1,
        widgetEqHitsPerKeystroke: 4,
        widgetEqMissesPerKeystroke: 0,
        rangesPerKeystroke: 80,
        widgetRangesPerKeystroke: 4,
        frameTimeouts: 0,
        setDocMs: 10,
      },
    ];

    expect(layoutRowsToStatRows(input)).toEqual([
      {
        tier: "100KB",
        phase: "layout:blocks",
        kind: "interaction",
        n: 20,
        meanMs: 10.2,
        p50Ms: 10.2,
        p95Ms: 15.8,
        maxMs: 15.8,
        budgetMs: 16.67,
        note: "dispatch p95=3.10ms, measures/key=1.50",
      },
    ]);
  });
});

describe("formatIsolationRunRanges", () => {
  it("states dispatch, frame and structural metrics as ranges across runs", () => {
    const md = formatIsolationRunRanges([
      {
        rows: [
          makeDeepRow({
            variant: "base",
            sizeBytes: 1024 * 1024,
            dispatchP95Ms: 23.1,
            frameP95Ms: 31.1,
            buildsPerKey: 1.04,
            rangesPerKey: 2400,
            docBytesPerKey: 120000,
          }),
        ],
        specSummary: [],
      },
      {
        rows: [
          makeDeepRow({
            variant: "base",
            sizeBytes: 1024 * 1024,
            dispatchP95Ms: 27.4,
            frameP95Ms: 35.2,
            buildsPerKey: 0.2,
            rangesPerKey: 1500,
            docBytesPerKey: 90000,
          }),
          makeDeepRow({
            variant: "broken",
            sizeBytes: 1024 * 1024,
            error: "Error: boom",
          }),
        ],
        specSummary: [],
      },
    ]);

    expect(md).toContain("- runs: 2");
    expect(md).toContain(
      "| base:1MB | prose-type | 2 | 23.10–27.40 | 31.10–35.20 | 0.20–1.04 | 1500.0–2400.0 | 90000–120000 |",
    );
    expect(md).not.toContain("broken");
    expect(md).not.toContain("ERROR");
  });
});

describe("benchmark registrations include editor surfaces", () => {
  it("registers editor-typing, editor-layout, and editor-isolation", () => {
    registerBenchmarkEntries();
    const ids = getBenchmarks().map((b) => b.id);
    expect(ids).toContain("editor-typing");
    expect(ids).toContain("editor-layout");
    expect(ids).toContain("editor-isolation");
  });
});

describe("formatEditorReport", () => {
  it("keeps the deep detail and the summary rows in one report", () => {
    const rows = deepRowsToStatRows([makeDeepRow()]);
    const md = formatEditorReport(
      "## Structural Telemetry (per-keystroke)",
      "Editor typing",
      rows,
      ["preset: heavy-mixed"],
    );

    expect(md).toContain("## Structural Telemetry (per-keystroke)");
    expect(md).toContain("Editor typing — summary rows");
    expect(md).toContain("| heavy-mixed:100KB | prose-type |");
    expect(md).toContain("preset: heavy-mixed");
  });
});

describe("waitForBenchEditorReady", () => {
  beforeEach(() => {
    getActiveViewMock.mockReset();
    resolveControllerMock.mockReset();
    settleMock.mockReset();
    settleMock.mockResolvedValue(undefined);
  });

  it("waits for the applied document and non-zero geometry, then settles before returning", async () => {
    const fixturePath = "bench-editor-scratch.md";
    let applied = "projects/Other.md";
    let height = 0;
    const originalReady = vi.fn();
    const controller = {
      getAppliedDocPath: () => applied,
      onDocumentReady: originalReady,
    };
    const view = {
      scrollDOM: { clientHeight: 0 },
    };
    Object.defineProperty(view.scrollDOM, "clientHeight", {
      get: () => height,
      configurable: true,
    });
    getActiveViewMock.mockReturnValue(view);
    resolveControllerMock.mockReturnValue(controller);
    settleMock.mockResolvedValue(undefined);

    const timer = setTimeout(() => {
      applied = fixturePath;
      height = 240;
      controller.onDocumentReady?.();
    }, 30);

    const ready = await waitForBenchEditorReady(fixturePath);
    clearTimeout(timer);

    expect(ready.view).toBe(view);
    expect(ready.controller).toBe(controller);
    expect(settleMock).toHaveBeenCalled();
    expect(controller.onDocumentReady).toBe(originalReady);
  });

  it("survives a stale showTab overwrite during the settle frame", async () => {
    const fixturePath = "bench-editor-scratch.md";
    const originalReady = vi.fn();
    let applied = fixturePath;
    let height = 320;
    let settleCount = 0;
    const controller = {
      getAppliedDocPath: () => applied,
      onDocumentReady: originalReady,
    };
    const view = { scrollDOM: { clientHeight: height } };
    Object.defineProperty(view.scrollDOM, "clientHeight", {
      get: () => height,
      configurable: true,
    });
    getActiveViewMock.mockReturnValue(view);
    resolveControllerMock.mockReturnValue(controller);
    settleMock.mockImplementation(async () => {
      settleCount += 1;
      if (settleCount === 1) {
        applied = "stale.md";
        setTimeout(() => {
          applied = fixturePath;
          controller.onDocumentReady?.();
        }, 5);
      }
    });

    const ready = await waitForBenchEditorReady(fixturePath);
    expect(settleCount).toBeGreaterThanOrEqual(2);
    expect(ready.controller).toBe(controller);
    expect(controller.onDocumentReady).toBe(originalReady);
  });
});
