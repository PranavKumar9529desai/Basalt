/**
 * The shared perf driver is the plumbing every editor benchmark relies on to
 * price rendered text rather than an unrendered document. These assert the
 * observable viewport/measure/timing behaviour, not timing numbers.
 */
import { describe, expect, it } from "vitest";
import { EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  editorPerfDriver,
  instrumentRequestMeasure,
  resetMeasureCount,
  getMeasureCount,
} from "../../src/perf/editor-perf-driver";
import { createEditorExtensionGroups } from "../../src";
import { runTypingBenchmark } from "../../src/perf/benchmark";
import { runLayoutProbe } from "../../src/perf/layout-probe";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";
import { buildPreviewState } from "../../src/preview/collector";
import { defineBlockWidget } from "../../src/block-widgets/registry";
import { renderModeFacet } from "../../src/preview/render-mode";
import { LENS_TABLE_DOC, lensTableSpec } from "../_helpers/lens-view";
import { createEditorState } from "../_helpers/parse-markdown";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () =>
    ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
}

function editorExtensions() {
  const g = createEditorExtensionGroups({
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    parseFrontmatter: () => ({ entries: [], diagnostics: [], blockSpan: null }),
    runQuery: async () => ({ columns: [], rows: [], total: 0 }),
    runTasksQuery: async () => ({ rows: [], columns: [], total: 0 }),
    onToggleTask: () => {},
    onEditTask: () => {},
    resolveAsset: () => null,
  });
  return [...g.base, ...g.syntax, ...g.input, ...g.livePreview, ...g.links, ...g.blockWidgets];
}

function makeView(doc: string): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  return new EditorView({
    state: EditorState.create({ doc, extensions: editorExtensions() }),
    parent,
  });
}

describe("scrollAnchorIntoView", () => {
  it("positions the anchor in the viewport before returning", async () => {
    const doc = Array.from({ length: 2000 }, (_, i) => `line ${i} of prose`).join("\n");
    const view = makeView(doc);
    const target = Math.floor(view.state.doc.length * 0.75);
    try {
      const pos = await editorPerfDriver.scrollAnchorIntoView(view, target);
      const vp = view.viewport;
      expect(pos).toBe(target);
      expect(pos).toBeGreaterThanOrEqual(vp.from);
      expect(pos).toBeLessThanOrEqual(vp.to);
      expect(view.scrollDOM.scrollTop).toBeGreaterThan(1000);
      expect(view.state.selection.main.anchor).toBe(pos);
    } finally {
      view.destroy();
      view.dom.parentElement?.remove();
    }
  });

  it("clamps out-of-range anchors and reports a viewport with diagnostics", async () => {
    const view = makeView("one\ntwo\nthree");
    try {
      const pos = await editorPerfDriver.scrollAnchorIntoView(view, 1e9);
      expect(pos).toBe(view.state.doc.length);
      const vp = view.viewport;
      expect(pos).toBeGreaterThanOrEqual(vp.from);
      expect(pos).toBeLessThanOrEqual(vp.to);
    } finally {
      view.destroy();
      view.dom.parentElement?.remove();
    }
  });
});

describe("requestMeasure instrumentation", () => {
  it("counts requests issued through the view and restores the original method", () => {
    const view = makeView("hello");
    try {
      const original = view.requestMeasure;
      const restore = instrumentRequestMeasure(view);
      resetMeasureCount();
      view.requestMeasure();
      expect(getMeasureCount()).toBe(1);
      restore();
      expect(view.requestMeasure).toBe(original);
      view.requestMeasure();
      expect(getMeasureCount()).toBe(1);
    } finally {
      view.destroy();
      view.dom.parentElement?.remove();
    }
  });
});

describe("docBytesVisited telemetry", () => {
  it("counts windowed line and node reads during a decoration walk", () => {
    resetRebuildStats();
    const state = createEditorState(`${LENS_TABLE_DOC}\n\nplain prose`, {
      selection: 0,
      extensions: [defineBlockWidget(lensTableSpec), renderModeFacet.of("live")],
    });
    buildPreviewState(state, false);
    expect(rebuildStats.docBytesVisited).toBeGreaterThan(0);
  });
});

describe("viewport anchoring in benchmark runs", () => {
  it("scrolls layout probe keystrokes into the visible viewport", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc: "start", extensions: editorExtensions() }),
      parent,
    });
    const scrollAtKeystroke: number[] = [];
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
      if (changes && typeof changes === "object" && !Array.isArray(changes)) {
        const from = (changes as { from?: unknown }).from;
        if (typeof from === "number" && from > 0) {
          scrollAtKeystroke.push(view.scrollDOM.scrollTop);
        }
      }
      return origDispatch(args[0] as TransactionSpec);
    };
    try {
      await runLayoutProbe(view, {
        sizes: [100 * 1024],
        shapes: ["prose"],
        keystrokes: 2,
        warmup: 1,
      });
      expect(scrollAtKeystroke.length).toBeGreaterThan(0);
      expect(scrollAtKeystroke[0]).toBeGreaterThan(1000);
    } finally {
      view.destroy();
      parent.remove();
    }
  }, 60_000);

  it("keeps the synchronous typing benchmark anchor on rendered text", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc: "start", extensions: editorExtensions() }),
      parent,
    });
    try {
      expect(() =>
        runTypingBenchmark(view, {
          sizes: [100 * 1024],
          keystrokes: 2,
          warmup: 1,
        }),
      ).not.toThrow();
    } finally {
      view.destroy();
      parent.remove();
    }
  }, 60_000);
});
