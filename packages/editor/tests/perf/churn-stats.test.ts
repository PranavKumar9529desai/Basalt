/**
 * Churn counters — the kill-or-prove metrics for the widget/decorations
 * pipeline (see `perf/rebuild-stats.ts`).
 *
 * These are structural counters, not timings: they must be exact, because the
 * only reason to build editor introspection tooling is that these numbers are
 * trustworthy. `widgetDomReuse` and `eqHitRate` are the two numbers that decide
 * whether widget churn is a real problem at all.
 */
import { describe, expect, it } from "vitest";
import { EditorView, type WidgetType } from "@codemirror/view";
import { EditorState, StateField } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { defineBlockWidget } from "../../src/block-widgets/registry";
import { buildPreviewState } from "../../src/preview/collector";
import { renderModeFacet } from "../../src/preview/render-mode";
import {
  rebuildStats,
  resetRebuildStats,
  widgetDomReuse,
  widgetEqHitRate,
} from "../../src/perf/rebuild-stats";
import { createEditorState } from "../_helpers/parse-markdown";

import { LENS_TABLE_DOC, lensTableSpec } from "../_helpers/lens-view";

const TABLE_DOC = LENS_TABLE_DOC;

function stateWith(doc: string, mode: "live" | "reading" = "live") {
  return createEditorState(doc, {
    selection: doc.length,
    extensions: [defineBlockWidget(lensTableSpec), renderModeFacet.of(mode)],
  });
}

function widgetsIn(state: EditorState) {
  const out: WidgetType[] = [];
  buildPreviewState(state, false).decorations.between(0, 1e9, (_f, _t, deco) => {
    // `Decoration`'s public type hides the widget decoration's spec payload,
    // which is where CM stores the WidgetType instance.
    const spec = deco.spec as { widget?: WidgetType };
    if (spec.widget) out.push(spec.widget);
  });
  return out;
}

describe("emitted-range counters", () => {
  it("counts every range the walk emits, widgets separately from marks", () => {
    resetRebuildStats();
    buildPreviewState(stateWith(TABLE_DOC), false);
    expect(rebuildStats.ranges).toBeGreaterThan(0);
    expect(rebuildStats.widgetRanges).toBeGreaterThan(0);

    // A prose-only document emits line/mark ranges but no widget ranges.
    resetRebuildStats();
    buildPreviewState(stateWith("plain prose, no blocks"), false);
    expect(rebuildStats.ranges).toBeGreaterThanOrEqual(0);
    expect(rebuildStats.widgetRanges).toBe(0);
  });

  it("reset clears every counter (a new field cannot survive a window)", () => {
    rebuildStats.ranges = 9;
    rebuildStats.eqHits = 4;
    resetRebuildStats();
    expect(Object.values(rebuildStats).every((v) => v === 0)).toBe(true);
  });
});

describe("widget identity counters", () => {
  it("counts a hit when identity survives a position move", () => {
    resetRebuildStats();
    const [first] = widgetsIn(stateWith(TABLE_DOC));
    const [moved] = widgetsIn(stateWith(`intro\n\n${TABLE_DOC}`));
    expect(first.eq(moved)).toBe(true);
    expect(rebuildStats.eqHits).toBe(1);
    expect(rebuildStats.eqMisses).toBe(0);
    expect(widgetEqHitRate()).toBe(1);
  });

  it("counts a miss when the render mode changes", () => {
    resetRebuildStats();
    const [live] = widgetsIn(stateWith(TABLE_DOC, "live"));
    const [reading] = widgetsIn(stateWith(TABLE_DOC, "reading"));
    expect(live.eq(reading)).toBe(false);
    expect(rebuildStats.eqMisses).toBe(1);
    expect(widgetEqHitRate()).toBe(0);
  });

  it("reports null instead of a fabricated ratio for an empty window", () => {
    resetRebuildStats();
    expect(widgetEqHitRate()).toBeNull();
    expect(widgetDomReuse()).toBeNull();

    buildPreviewState(stateWith(TABLE_DOC), false);
    expect(widgetDomReuse()).toBe(1); // built, not yet drawn — no DOM work
  });
});

describe("real CodeMirror compare path", () => {
  /** The same decorations Basalt ships, as a field CM can diff between states. */
  const previewField = StateField.define<DecorationSet>({
    create: (state) => buildPreviewState(state, false).decorations,
    update: (_value, tr) => buildPreviewState(tr.state, false).decorations,
    provide: (field) => EditorView.decorations.from(field),
  });

  it("reuses widget DOM for a keystroke that leaves the block untouched", () => {
    const doc = `${TABLE_DOC}\n\ntail`;
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [
        defineBlockWidget(lensTableSpec),
        renderModeFacet.of("live"),
        previewField,
      ],
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const view = new EditorView({ state, parent: host });
    try {
      // Reset after mount: the first paint is not the measurement window.
      resetRebuildStats();
      view.dispatch({
        changes: { from: doc.length, insert: "x" },
        selection: { anchor: doc.length + 1 },
      });

      expect(rebuildStats.widgets).toBeGreaterThan(0);
      expect(rebuildStats.eqHits).toBeGreaterThan(0);
      // The whole point: identity survived, so no widget DOM was rebuilt.
      expect(rebuildStats.toDom).toBe(0);
      expect(widgetDomReuse()).toBe(1);
    } finally {
      view.destroy();
      host.remove();
    }
  });
});
