/**
 * Long Animation Frame attribution — decomposition, culprit ranking, longtask
 * fallback, and attachment to stat rows. Synthetic entries only.
 */
import { describe, expect, it } from "vitest";
import {
  aggregateLoaf,
  attachLoafTelemetry,
  BenchTrace,
  normalizeLoafEntry,
  type LoafFrame,
  type StatRow,
} from "../src";

const slowFrame = {
  entryType: "long-animation-frame",
  startTime: 100,
  duration: 120,
  renderStart: 145,
  styleAndLayoutStart: 180,
  scripts: [
    {
      invoker: "Event dispatch",
      source: "app.js",
      sourceLine: 42,
      duration: 30,
    },
    { invoker: "setTimeout", source: "app.js", duration: 15 },
  ],
};

describe("LoAF normalization", () => {
  it("decomposes a slow frame into script, style/layout, and paint", () => {
    const frame = normalizeLoafEntry(slowFrame);
    expect(frame).toMatchObject({
      source: "long-animation-frame",
      scriptMs: 45,
      styleAndLayoutMs: 35,
      paintMs: 40,
      durationMs: 120,
    });
    expect(frame?.culprits[0]).toMatchObject({
      invoker: "Event dispatch",
      source: "app.js",
      sourceLine: 42,
      durationMs: 30,
    });
  });

  it("falls back to a whole-frame longtask attribution", () => {
    const frame = normalizeLoafEntry({
      entryType: "longtask",
      startTime: 0,
      duration: 60,
    });
    expect(frame).toBeNull();
    const trace = new BenchTrace();
    trace.recordFrameEntry({ entryType: "longtask", startTime: 0, duration: 60 });
    expect(trace.getWindows()).toHaveLength(0);
  });

  it("ranks repeated culprits by summed duration", () => {
    const frames = [slowFrame, slowFrame].flatMap((entry) => {
      const frame = normalizeLoafEntry(entry);
      return frame ? [frame] : [];
    });
    const summary = aggregateLoaf(frames);
    expect(summary.frameCount).toBe(2);
    expect(summary.scriptMs).toBe(90);
    expect(summary.culprits[0]?.durationMs).toBe(60);
    expect(summary.topCulprit?.invoker).toBe("Event dispatch");
  });

  it("maps Chromium PerformanceScriptTiming fields (sourceURL, sourceFunctionName, sourceCharPosition)", () => {
    const frame = normalizeLoafEntry({
      entryType: "long-animation-frame",
      startTime: 100,
      duration: 95,
      renderStart: 160,
      styleAndLayoutStart: 185,
      scripts: [
        {
          invoker: "TimerHandler:setTimeout",
          sourceURL: "app://app/assets/index-abc.js",
          sourceFunctionName: "recomputeTable",
          sourceCharPosition: 4219,
          duration: 55,
        },
      ],
    });
    expect(frame?.culprits[0]).toMatchObject({
      invoker: "TimerHandler:setTimeout",
      source: "app://app/assets/index-abc.js",
      functionName: "recomputeTable",
      sourceCharPosition: 4219,
      durationMs: 55,
    });
  });
});

describe("BenchTrace LoAF capture", () => {
  it("records frames in the window and reports the breakdown", async () => {
    const trace = new BenchTrace();
    await trace.setEnabled(true);
    trace.beginWindow({ tier: "t1", phase: "open-cold", rep: 0 });
    trace.recordFrameEntry(slowFrame);
    // A co-occurring long task does not replace a richer LoAF attribution.
    trace.recordFrameEntry({ entryType: "longtask", startTime: 100, duration: 120 });
    const win = await trace.endWindow();

    expect(win.browser.loaf.source).toBe("long-animation-frame");
    expect(win.browser.loaf.frameCount).toBe(1);
    expect(win.browser.loaf.scriptMs).toBe(45);
    expect(win.browser.loaf.styleAndLayoutMs).toBe(35);
    expect(win.browser.loaf.paintMs).toBe(40);
    expect(win.browser.loaf.topCulprit?.invoker).toBe("Event dispatch");
    expect(win.browser.longTaskCount).toBe(1);
    expect(trace.formatReport("Trace")).toContain("Long Animation Frames");
    await trace.setEnabled(false);
  });

  it("degrades cleanly when only longtask entries are available", async () => {
    const trace = new BenchTrace();
    await trace.setEnabled(true);
    trace.beginWindow({ tier: "t1", phase: "open-cold", rep: 0 });
    trace.recordFrameEntry({ entryType: "longtask", startTime: 0, duration: 60 });
    const win = await trace.endWindow();
    expect(win.browser.loaf.source).toBe("longtask");
    expect(win.browser.loaf.scriptMs).toBe(60);
    expect(win.browser.loaf.styleAndLayoutMs).toBe(0);
    await trace.setEnabled(false);
  });
});

describe("attachLoafTelemetry", () => {
  it("attaches attribution to the matching row without changing raw values", () => {
    const frame = normalizeLoafEntry(slowFrame) as LoafFrame;
    const rows: StatRow[] = [
      {
        tier: "t1",
        phase: "open-cold",
        n: 8,
        meanMs: 1,
        p50Ms: 1.25,
        p95Ms: 2.75,
        maxMs: 9.5,
      },
    ];
    const enriched = attachLoafTelemetry(rows, [
      {
        tier: "t1",
        phase: "open-cold",
        browser: { loafFrames: [frame] },
      },
    ]);
    expect(enriched[0]?.loafSummary?.topCulprit?.invoker).toBe("Event dispatch");
    expect(enriched[0]).toMatchObject({ p50Ms: 1.25, p95Ms: 2.75, maxMs: 9.5 });
    expect(rows[0]?.loafSummary).toBeUndefined();
  });
});
