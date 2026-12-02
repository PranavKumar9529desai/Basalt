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
import { phaseSpanLabel } from "../../src/perf/lens/report";
import type { LensRebuild } from "../../src/perf/lens/types";
import {
  measureSites,
  noteMeasure,
  resetMeasureSites,
  setMeasuresEnabled,
} from "../../src/perf/lens/measures";
import {
  LENS_TABLE_DOC,
  mountLensView as mountRawLensView,
} from "../_helpers/lens-view";
import { ensureSyntaxTree } from "@codemirror/language";
import { generateShapedDoc } from "../../src/perf/layout-probe";
import {
  rebuildPreview,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { flushFrame } from "../../src/perf/lens/frame";
import {
  endSpan,
  notePhaseSpan,
  spansAllowed,
  startSpan,
} from "../../src/perf/lens/spans";
import {
  rebuildStats,
  resetRebuildStats,
  widgetDomReuse,
  widgetEqHitRate,
} from "../../src/perf/rebuild-stats";

/** Widgets (and their identity-hit counters) only exist once the tree covers
 *  the doc. Force it before the keystroke so `eqHits` is independent of how far
 *  CM6's 20 ms create-time parse got under load. */
function mountLensView(doc = LENS_TABLE_DOC) {
  const mounted = mountRawLensView(doc);
  ensureSyntaxTree(mounted.view.state, mounted.view.state.doc.length, 10_000);
  mounted.view.dispatch({ effects: rebuildPreview.of(null) });
  return mounted;
}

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
      // A forced rebuild after attach makes widget `eq` calls happen inside the
      // recording window on every Bun version, not only when the create-time
      // parse happens to finish after attach.
      view.dispatch({ effects: rebuildPreview.of(null) });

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
      expect(lens.snapshot().phaseSpans).toEqual([]);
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
      expect(before.phaseSpans.length).toBeGreaterThan(0);

      lens.reset();
      const after = lens.snapshot();
      expect(lens.isAttached()).toBe(true);
      expect(after.totals.docChanges).toBe(0);
      expect(after.widgetEvents).toHaveLength(0);
      expect(after.phaseSpans).toEqual([]);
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

  it("attributes a keystroke to labelled diagnostic phase spans while attached", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      const cell = LENS_TABLE_DOC.indexOf("| 1 | 2 |") + 3;
      view.dispatch({ changes: { from: cell, to: cell + 1, insert: "9" } });
      lens.flush();

      const spans = lens.snapshot().phaseSpans;
      const phases = new Set(spans.map((span) => span.phase));
      expect(phases.has("preview-build")).toBe(true);
      expect(phases.has("preview-window")).toBe(true);
      expect(phases.has("widget-dom")).toBe(true);
      expect(spans.every((span) => span.label.includes("diagnostic"))).toBe(true);
      expect(spans.every((span) => typeof span.frame === "number")).toBe(true);

      const report = lens.formatReport(view);
      expect(report).toContain("## Diagnostic phase spans");
      expect(report).toContain("preview build (diagnostic)");
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("records no phase spans and reads no clock while unattached", () => {
    const { view, host } = mountLensView();
    try {
      lens.detach();
      notePhaseSpan("preview-build", 1);
      const startedAt = startSpan();
      expect(startedAt).toBeNull();
      endSpan("preview-window", startedAt);
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "y" } });
      lens.flush();

      expect(lens.snapshot().phaseSpans).toEqual([]);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("counts the measure phase by site instead of timing a fourth seam", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      noteMeasure("embed-media");
      const spans = lens.snapshot().phaseSpans.filter((s) => s.phase === "measure");
      expect(spans.length).toBeGreaterThan(0);
      expect(spans[0]?.label).toContain("diagnostic");
      expect(spans[0]?.site).toBe("embed-media");
      expect(spans[0]?.count).toBe(1);
      expect(spans[0]?.ms).toBe(0);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("flags a whole-note walk in the shared snapshot and the markdown report", () => {
    const { view, host } = mountLensView(generateShapedDoc(100 * 1024, "blocks"));
    try {
      lens.attach(view);
      view.dispatch({
        effects: setPreviewWindow.of({
          window: { from: 0, to: 4096 },
          coverage: { from: 0, to: 4000 },
          mode: "window",
        }),
      });
      const pos = view.state.doc.length;
      view.dispatch({
        changes: { from: pos, insert: "x" },
        selection: { anchor: pos + 1 },
      });
      // Observed counters of a keystroke that re-walks the note instead of the
      // decorated window; the real keystroke path feeds the same stats object.
      rebuildStats.builds = 1;
      rebuildStats.docBytesVisited = 1450000;
      rebuildStats.nodesVisited = 12690;
      rebuildStats.ranges = 13458;
      rebuildStats.widgetRanges = 2328;

      lens.flush();
      const snap = lens.snapshot(view);
      const flag = snap.flags.find((f) => f.startsWith("full-document-walk:"));
      expect(flag).toContain("1450000 bytes materialised");
      expect(flag).toContain("12690 nodes visited");
      expect(lens.formatReport(view)).toContain("full-document-walk:");
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("snapshot and report fall back to the attached view when none is passed", () => {
    const { view, host } = mountLensView(generateShapedDoc(100 * 1024, "blocks"));
    try {
      lens.attach(view);
      view.dispatch({
        effects: setPreviewWindow.of({
          window: { from: 0, to: 4096 },
          coverage: { from: 0, to: 4000 },
          mode: "window",
        }),
      });
      const pos = view.state.doc.length;
      view.dispatch({
        changes: { from: pos, insert: "x" },
        selection: { anchor: pos + 1 },
      });
      rebuildStats.builds = 1;
      rebuildStats.docBytesVisited = 1450000;
      rebuildStats.nodesVisited = 12690;
      rebuildStats.ranges = 13458;
      rebuildStats.widgetRanges = 2328;
      lens.flush();

      const implicit = lens.snapshot();
      const explicit = lens.snapshot(view);
      expect(implicit.flags).toEqual(explicit.flags);
      expect(implicit.flags.some((f) => f.startsWith("full-document-walk:"))).toBe(
        true,
      );
      expect(implicit.internals).toEqual(explicit.internals);
      expect(lens.formatReport()).toContain("full-document-walk:");
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("names the measure site inside diagnostic phase spans", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      noteMeasure("embed-media");
      const span = lens.snapshot().phaseSpans.find((s) => s.phase === "measure");
      if (!span) throw new Error("no measure span recorded");
      expect(span.site).toBe("embed-media");
      expect(phaseSpanLabel(span)).toBe("measure @ embed-media (diagnostic)");
      expect(lens.formatReport()).toContain("| measure @ embed-media (diagnostic) |");
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("leaves caret, scroll and window-only updates unflagged on small and large notes", () => {
    for (const doc of [undefined, generateShapedDoc(100 * 1024, "blocks")]) {
      const { view, host } = mountLensView(doc);
      try {
        lens.attach(view);
        lens.reset();
        const to = Math.min(4096, view.state.doc.length);
        view.dispatch({ selection: { anchor: Math.min(10, to) } });
        view.dispatch({
          effects: setPreviewWindow.of({
            window: { from: 0, to },
            coverage: { from: 0, to: Math.min(to, 2000) },
            mode: "window",
          }),
        });
        lens.flush();
        const flags = lens.snapshot(view).flags.filter((f) =>
          /^(full-document-walk|range-churn|dom-churn):/.test(f),
        );
        expect(flags).toEqual([]);
      } finally {
        lens.detach();
        view.destroy();
        host.remove();
      }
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
  const rebuild = (over: Partial<LensRebuild> = {}): LensRebuild => ({
    builds: 1,
    nodesVisited: 45,
    docBytesVisited: 6329,
    ranges: 88,
    widgetRanges: 11,
    domReuse: 1,
    eqHitRate: 1,
    ...over,
  });

  const structural = (flags: readonly string[]) =>
    flags.filter((f) => /^(full-document-walk|range-churn|dom-churn):/.test(f));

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

  it("names a whole-note walk with bytes and nodes against the decorated window", () => {
    const flags = evaluate({
      frames: [],
      events: [],
      warnings: [],
      rebuild: rebuild({
        nodesVisited: 12690,
        docBytesVisited: 1450000,
        ranges: 13458,
        widgetRanges: 2328,
      }),
      windowBytes: 4096,
      docBytes: 102438,
      renderedWidgets: 11,
    });
    const flag = flags.find((f) => f.startsWith("full-document-walk:"));
    expect(flag).toContain("1450000 bytes materialised");
    expect(flag).toContain("12690 nodes visited");
    expect(flag).toContain("4096-byte decorated window");
    expect(flag).toContain("102438-byte note");
  });

  it("names range churn with ranges emitted against widgets rendered", () => {
    const flags = evaluate({
      frames: [],
      events: [],
      warnings: [],
      rebuild: rebuild({ ranges: 13458, widgetRanges: 2328 }),
      windowBytes: 4096,
      docBytes: 102438,
      renderedWidgets: 11,
    });
    const flag = flags.find((f) => f.startsWith("range-churn:"));
    expect(flag).toContain("13458 ranges emitted");
    expect(flag).toContain("11 widgets rendered");
  });

  it("names DOM churn with widget DOM built against widgets rendered on a keystroke", () => {
    const events = Array.from({ length: 48 }, (_, i) => ({
      kind: "toDom" as const,
      specId: "lens-table",
      key: `k${i}`,
      mode: "live",
      from: i,
      ms: 0,
      t: i,
      frame: 1,
    }));
    const flags = evaluate({
      frames: [frame({ frame: 1, updates: 1, docChanges: 1 })],
      events,
      warnings: [],
      rebuild: rebuild(),
      windowBytes: 4096,
      docBytes: 102438,
      renderedWidgets: 11,
    });
    const flag = flags.find((f) => f.startsWith("dom-churn:"));
    expect(flag).toContain("48 widget DOM roots built");
    expect(flag).toContain("11 widgets rendered");
  });

  it("does not flag window-scoped work, small notes, or caret and window movement", () => {
    const cases = [
      {
        work: rebuild({
          nodesVisited: 3,
          docBytesVisited: 137,
          ranges: 1,
          widgetRanges: 1,
        }),
        frames: [frame({ frame: 1, updates: 1, docChanges: 1 })],
        windowBytes: 52,
        docBytes: 53,
        renderedWidgets: 1,
      },
      {
        work: rebuild(),
        frames: [frame({ frame: 1, updates: 1, docChanges: 1 })],
        windowBytes: 4096,
        docBytes: 102438,
        renderedWidgets: 11,
      },
      {
        work: rebuild({
          builds: 2,
          nodesVisited: 99,
          docBytesVisited: 13994,
          ranges: 194,
          widgetRanges: 24,
        }),
        frames: [
          frame({ frame: 1, updates: 2, selectionSets: 1, viewportChanges: 1 }),
        ],
        windowBytes: 5000,
        docBytes: 102438,
        renderedWidgets: 11,
      },
    ];
    for (const c of cases) {
      expect(
        structural(
          evaluate({
            frames: c.frames,
            events: [],
            warnings: [],
            rebuild: c.work,
            windowBytes: c.windowBytes,
            docBytes: c.docBytes,
            renderedWidgets: c.renderedWidgets,
          }),
        ),
      ).toEqual([]);
    }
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

describe("phase span gate", () => {
  it("records spans only in dev or bench builds", () => {
    expect(spansAllowed({ DEV: true })).toBe(true);
    expect(spansAllowed({ VITE_BENCH: "1" })).toBe(true);
    expect(spansAllowed({ DEV: false, VITE_BENCH: undefined })).toBe(false);
  });
});
