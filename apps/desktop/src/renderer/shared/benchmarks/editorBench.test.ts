import { describe, expect, it } from "vitest";
import { getBenchmarks } from "@workspace/benchmarks";
import type { DeepBenchmarkRow } from "@workspace/editor/deep-benchmark";
import type { LayoutProbeRow } from "@workspace/editor/layout-probe";
import { deepRowsToStatRows, layoutRowsToStatRows } from "./editorBench";
import { registerBenchmarkEntries } from "./registrations";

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

describe("benchmark registrations include editor surfaces", () => {
  it("registers editor-typing, editor-layout, and editor-isolation", () => {
    registerBenchmarkEntries();
    const ids = getBenchmarks().map((b) => b.id);
    expect(ids).toContain("editor-typing");
    expect(ids).toContain("editor-layout");
    expect(ids).toContain("editor-isolation");
  });
});
