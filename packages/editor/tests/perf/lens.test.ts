/**
 * EditorLens — the recorder must be trustworthy, because every conclusion
 * drawn from a snapshot is an argument from its numbers.
 *
 * Covered: attachment is observable and detachable, updates and measure-phase
 * updates are distinguished, widget lifecycle events are attributed to a spec,
 * and every sentinel trigger fires on the structural condition it claims.
 */
import { afterEach, describe, expect, it } from "vitest";
import { lens } from "../../src/perf/lens";
import { evaluate, type SentinelInput } from "../../src/perf/lens/sentinel";
import {
  measureSites,
  noteMeasure,
  resetMeasureSites,
  setMeasuresEnabled,
} from "../../src/perf/lens/measures";
import { LENS_TABLE_DOC, mountLensView } from "../_helpers/lens-view";
import { flushFrame } from "../../src/perf/lens/frame";
import {
  rebuildStats,
  resetRebuildStats,
  widgetDomReuse,
  widgetEqHitRate,
} from "../../src/perf/rebuild-stats";

afterEach(() => {
  lens.detach();
  resetMeasureSites();
  resetRebuildStats();
});

describe("recorder", () => {
  it("counts dispatch updates and attributes widget lifecycle events", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      expect(lens.isAttached()).toBe(true);

      view.dispatch({
        changes: { from: LENS_TABLE_DOC.length, insert: "x" },
        selection: { anchor: LENS_TABLE_DOC.length + 1 },
      });
      lens.flush();

      const snap = lens.snapshot();
      expect(snap.totals.docChanges).toBeGreaterThan(0);
      expect(snap.totals.updates).toBeGreaterThan(0);
      expect(snap.totals.constructs).toBeGreaterThan(0);
      expect(snap.totals.eqHits).toBeGreaterThan(0);
      expect(snap.rebuild).toEqual({
        builds: rebuildStats.builds,
        nodesVisited: rebuildStats.nodesVisited,
        docBytesVisited: rebuildStats.docBytesVisited,
        ranges: rebuildStats.ranges,
        widgetRanges: rebuildStats.widgetRanges,
        domReuse: widgetDomReuse(),
        eqHitRate: widgetEqHitRate(),
      });
      expect(snap.rebuild.builds).toBeGreaterThan(0);
      expect(snap.rebuild.nodesVisited).toBeGreaterThan(0);
      const report = lens.formatReport();
      expect(report).toContain("| spec |");
      expect(report).toContain("## Rebuild signature");
      expect(report).toContain(`| preview builds | ${snap.rebuild.builds} |`);
      expect(report).toContain(`| nodes visited | ${snap.rebuild.nodesVisited} |`);
      expect(report).toContain(
        `| document bytes | ${snap.rebuild.docBytesVisited} |`,
      );
      expect(report).toContain(`| ranges emitted | ${snap.rebuild.ranges} |`);
      expect(report).toContain(
        `| widget-bearing ranges | ${snap.rebuild.widgetRanges} |`,
      );
      expect(report).toContain(
        `| DOM reuse | ${snap.rebuild.domReuse?.toFixed(3) ?? "n/a"} |`,
      );
      expect(report).toContain(
        `| identity hit rate | ${snap.rebuild.eqHitRate?.toFixed(3) ?? "n/a"} |`,
      );
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("stops recording once detached", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "x" } });
      lens.flush();
      const before = lens.snapshot().totals.docChanges;

      lens.detach();
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "y" } });
      lens.flush();

      expect(lens.isAttached()).toBe(false);
      expect(lens.snapshot().totals.docChanges).toBe(before);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("keeps totals when idle frames evict the ring", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "x" } });
      lens.flush();
      const before = lens.snapshot().totals.docChanges;
      expect(before).toBeGreaterThan(0);

      // A developer who pauses before dumping must still see their work: idle
      // frames must not reset the counters.
      for (let i = 0; i < 700; i += 1) flushFrame();
      expect(lens.snapshot().totals.docChanges).toBe(before);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("reset clears the window without detaching", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "x" } });
      lens.flush();
      const before = lens.snapshot();
      expect(before.totals.docChanges).toBeGreaterThan(0);
      expect(before.rebuild.builds).toBeGreaterThan(0);
      expect(before.widgetEvents.length).toBeGreaterThan(0);

      lens.reset();
      const after = lens.snapshot();
      expect(lens.isAttached()).toBe(true);
      expect(after.totals.docChanges).toBe(0);
      expect(after.widgetEvents).toHaveLength(0);
      expect(Object.values(measureSites()).every((n) => n === 0)).toBe(true);
      expect(after.rebuild).toEqual({
        builds: 0,
        nodesVisited: 0,
        docBytesVisited: 0,
        ranges: 0,
        widgetRanges: 0,
        domReuse: null,
        eqHitRate: null,
      });
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("arming starts a clean window instead of inheriting the last one", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "x" } });
      lens.flush();
      expect(lens.snapshot().rebuild.builds).toBeGreaterThan(0);

      lens.detach();
      lens.attach(view);
      expect(lens.snapshot().rebuild.builds).toBe(0);
      expect(lens.snapshot().totals.docChanges).toBe(0);
    } finally {
      view.destroy();
      host.remove();
    }
  });
});

describe("sentinel", () => {
  const frame = (over: Partial<SentinelInput["frames"][number]>) => ({
    frame: 0,
    updates: 0,
    measureUpdates: 0,
    transactions: 0,
    docChanges: 0,
    selectionSets: 0,
    geometryChanges: 0,
    heightChanges: 0,
    viewportChanges: 0,
    widgetEvents: 0,
    ...over,
  });

  it("flags the same widget rebuilt across three consecutive frames", () => {
    const events = [1, 2, 3].map((n) => ({
      kind: "toDom" as const,
      specId: "mermaid",
      key: "same-key",
      mode: "live",
      from: 10,
      ms: 0,
      t: n,
      frame: n,
    }));
    const flags = evaluate({ frames: [], events, warnings: [] });
    expect(flags.some((f) => f.startsWith("widget-churn: mermaid"))).toBe(true);
  });

  it("does not flag a widget rebuilt in non-consecutive frames", () => {
    const events = [1, 4, 9].map((n) => ({
      kind: "toDom" as const,
      specId: "mermaid",
      key: "same-key",
      mode: "live",
      from: 10,
      ms: 0,
      t: n,
      frame: n,
    }));
    expect(evaluate({ frames: [], events, warnings: [] })).toHaveLength(0);
  });

  it("flags a measure loop and an update storm, and surfaces CM's warning", () => {
    const flags = evaluate({
      frames: [
        frame({ frame: 1, updates: 1, measureUpdates: 6 }),
        frame({ frame: 2, updates: 9 }),
      ],
      events: [],
      warnings: ["Measure loop restarted more than 5 times"],
    });
    expect(flags.some((f) => f.startsWith("measure-loop:"))).toBe(true);
    expect(flags.some((f) => f.startsWith("update-storm:"))).toBe(true);
    expect(flags.some((f) => f.startsWith("cm-warning:"))).toBe(true);
  });

  it("a single measure update (image decode) is not a loop", () => {
    const flags = evaluate({
      frames: [frame({ frame: 1, updates: 0, measureUpdates: 1 })],
      events: [],
      warnings: [],
    });
    expect(flags).toHaveLength(0);
  });

  it("flags a spec that builds far more widget DOM than it destroys", () => {
    const events = Array.from({ length: 33 }, (_, i) => ({
      kind: "toDom" as const,
      specId: "mermaid",
      key: `k${i}`,
      mode: "live",
      from: i,
      ms: 0,
      t: i,
      frame: 1,
    }));
    const flags = evaluate({ frames: [], events, warnings: [] });
    expect(flags.some((f) => f.startsWith("widget-dom-leak: mermaid"))).toBe(true);
  });

  it("a legitimate selection-only frame is not an update storm", () => {
    const flags = evaluate({
      frames: [frame({ frame: 1, updates: 6, selectionSets: 6 })],
      events: [],
      warnings: [],
    });
    expect(flags).toHaveLength(0);
  });
});

describe("measure sites", () => {
  it("counts per call site instead of one global number", () => {
    resetMeasureSites();
    setMeasuresEnabled(true);
    noteMeasure("embed-media");
    noteMeasure("embed-media");
    noteMeasure("block-controller");
    expect(measureSites()).toMatchObject({
      "embed-media": 2,
      "block-controller": 1,
      capabilities: 0,
    });
    setMeasuresEnabled(false);
  });

  it("counts nothing while detached (production overhead is zero)", () => {
    resetMeasureSites();
    setMeasuresEnabled(false);
    noteMeasure("embed-media");
    expect(measureSites()["embed-media"]).toBe(0);
  });
});
