/**
 * The window contract: a build must be a function of what is visible, never of
 * document length. These are the tests that fail when someone reintroduces a
 * document-wide walk (including via `tree.iterate({from,to})`, which still
 * visits every sibling).
 */
import { describe, expect, it } from "vitest";
import type { EditorState } from "@codemirror/state";
import { EditorState as State, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { createEditorState } from "../_helpers/parse-markdown";
import { generateShapedDoc } from "../../src/perf/layout-probe";
import { iterateWindow } from "../../src/preview/collector/window";
import {
  buildPreviewState,
  buildPreviewWindow,
  type PreviewWindow,
} from "../../src/preview/collector";
import {
  livePreviewField,
  livePreviewPlugin,
  previewBuildModeFacet,
  setPreviewWindow,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import { setComposing } from "../../src/preview/composition";
import { setPointerHold } from "../../src/preview/pointer-hold";
import { renderModeFacet } from "../../src/preview/render-mode";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";

const widgets = commonBlockWidgetExtensions({
  runQuery: async () => ({ columns: [], rows: [] }) as never,
  onOpenLink: () => {},
  runTasksQuery: async () => ({ rows: [] }) as never,
});

/** Publish a full Lezer tree so window assertions measure the same parse on
 *  every run; CM6's 20 ms create-time budget can leave a partial tree. */
function completeTree(state: EditorState): EditorState {
  ensureSyntaxTree(state, state.doc.length, 10_000);
  return state.update({}).state;
}

function stateFor(doc: string): EditorState {
  return completeTree(
    createEditorState(doc, {
      extensions: [livePreviewPlugin, ...widgets],
    }),
  );
}

function intersectFilter(
  state: EditorState,
  from: number,
  to: number,
): string[] {
  const out: string[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (
        node.type.name !== "Document" &&
        node.to > from &&
        node.from < to
      ) {
        out.push(`${node.from}:${node.to}:${node.type.name}`);
      }
    },
  });
  return out.sort();
}

function intersectWindow(
  state: EditorState,
  from: number,
  to: number,
): string[] {
  const out: string[] = [];
  iterateWindow(syntaxTree(state), from, to, (node) => {
    out.push(`${node.from}:${node.to}:${node.type.name}`);
  });
  return out.sort();
}

function windowLines(state: EditorState, first: number, last: number) {
  return {
    from: state.doc.line(first).from,
    to: state.doc.line(Math.min(last, state.doc.lines)).to,
  };
}

/** `blocks` fixtures share their head at every size, so one caret and one
 *  window address the same table in both notes. */
function typeBesideWidget(sizeBytes: number) {
  const doc = generateShapedDoc(sizeBytes, "blocks");
  const window: PreviewWindow = { from: 0, to: 4000 };

  let caret = -1;
  syntaxTree(stateFor(doc)).iterate({
    enter(node) {
      if (caret === -1 && node.type.name === "Table") caret = node.to;
    },
  });
  if (caret < 0 || caret >= window.to) {
    throw new Error("fixture has no table inside the preview window");
  }

  const state = completeTree(
    createEditorState(doc, {
      selection: caret,
      extensions: [livePreviewPlugin, ...widgets],
    }),
  );
  const host = document.createElement("div");
  document.body.appendChild(host);
  const view = new EditorView({ state, parent: host });
  try {
    view.dispatch({
      effects: setPreviewWindow.of({
        window,
        coverage: window,
        mode: "window",
      }),
    });
    resetRebuildStats();
    view.dispatch({
      changes: { from: caret, insert: "x" },
      selection: { anchor: caret + 1 },
      annotations: Transaction.userEvent.of("input.type"),
    });
    return {
      window: view.state.field(livePreviewField).window,
      nodes: rebuildStats.nodesVisited,
      bytes: rebuildStats.docBytesVisited,
      builds: rebuildStats.builds,
      widgetRanges: rebuildStats.widgetRanges,
    };
  } finally {
    view.destroy();
    host.remove();
  }
}

describe("iterateWindow", () => {
  it("visits exactly the nodes intersecting the window", () => {
    const state = stateFor(
      generateShapedDoc(100 * 1024, "mixed"),
    );
    for (const [first, last] of [
      [1, 40],
      [50, 90],
      [200, 240],
    ]) {
      const { from, to } = windowLines(state, first, last);
      expect(intersectWindow(state, from, to)).toEqual(
        intersectFilter(state, from, to),
      );
    }
  });
});

describe("buildPreviewWindow", () => {
  it("does the same work for the same window regardless of document size", () => {
    const results = [4096, 10240, 100 * 1024, 500 * 1024].map((size) => {
      const state = stateFor(generateShapedDoc(size, "blocks"));
      // Same lines near the top exist identically in every generated doc.
      const window = windowLines(state, 5, 70);
      resetRebuildStats();
      const build = buildPreviewWindow(state, window, {
        hasFocus: false,
        budgetMs: 1000,
      });
      return {
        size,
        nodes: rebuildStats.nodesVisited,
        widgets: rebuildStats.widgets,
        decorations: build.decorations.size,
      };
    });

    const [first] = results;
    for (const row of results) {
      expect(row.nodes).toBe(first.nodes);
      expect(row.widgets).toBe(first.widgets);
      expect(row.decorations).toBe(first.decorations);
    }
  });

  it("never touches nodes beyond the window", () => {
    const state = stateFor(generateShapedDoc(500 * 1024, "dql"));
    const window = windowLines(state, 5, 40);
    resetRebuildStats();
    buildPreviewWindow(state, window, { hasFocus: false, budgetMs: 1000 });
    // A windowed build of 36 lines must stay in the low hundreds of nodes even
    // on a 500 KB note; document-wide builds are ~8k.
    expect(rebuildStats.nodesVisited).toBeLessThan(400);
  });

  it("document mode still renders every block (export/print path)", () => {
    const state = stateFor(generateShapedDoc(100 * 1024, "dql"));
    const documentBuild = buildPreviewState(state, false);
    const windowBuild = buildPreviewWindow(
      state,
      windowLines(state, 5, 40),
      { hasFocus: false, budgetMs: 1000 },
    );
    expect(documentBuild.decorations.size).toBeGreaterThan(
      windowBuild.decorations.size,
    );
    expect(documentBuild.mode).toBe("document");
    expect(windowBuild.mode).toBe("window");
  });
});

describe("livePreviewField window bridge", () => {
  it("keeps work flat across note lengths at the wired keystroke path (ADR-012: preview build cost is a function of the preview window, not the note)", () => {
    const small = typeBesideWidget(20 * 1024);
    const large = typeBesideWidget(100 * 1024);

    expect(small.window).toEqual(large.window);
    expect(small.builds).toBe(1);
    expect(large.builds).toBe(1);
    expect(small.widgetRanges).toBeGreaterThan(0);
    expect(large.widgetRanges).toBeGreaterThan(0);
    expect(large.nodes).toBe(small.nodes);
    expect(large.bytes).toBe(small.bytes);
  });

  it("decorates exactly the window handed to it", () => {
    const doc = generateShapedDoc(100 * 1024, "blocks");
    const state = stateFor(doc);
    const view = new EditorView({ state, parent: document.body });
    const window = windowLines(view.state, 40, 90);
    resetRebuildStats();
    view.dispatch({
      effects: setPreviewWindow.of({
        window,
        coverage: window,
        mode: "window",
      }),
    });
    const field = view.state.field(livePreviewField);
    expect(field.window).toEqual(window);
    expect(field.mode).toBe("window");
    expect(field.decorations.size).toBeGreaterThan(0);
    expect(rebuildStats.nodesVisited).toBeLessThan(400);
    view.destroy();
  });

  it("builds the whole document only in document mode", () => {
    const doc = generateShapedDoc(20 * 1024, "blocks");
    const state = State.create({
      doc,
      extensions: [
        previewBuildModeFacet.of("document"),
        livePreviewPlugin,
        ...widgets,
      ],
    });
    const field = state.field(livePreviewField);
    expect(field.mode).toBe("document");
    expect(field.window).toEqual({ from: 0, to: doc.length });
  });
});

describe("interaction gates", () => {
  it("maps instead of rebuilding while an IME composition is active", () => {
    const doc = generateShapedDoc(20 * 1024, "blocks");
    let state = stateFor(doc);
    const before = state.field(livePreviewField).decorations.size;
    state = state.update({ effects: setComposing.of(true) }).state;

    resetRebuildStats();
    state = state.update({
      changes: { from: 10, insert: "x" },
    }).state;
    expect(rebuildStats.builds).toBe(0);
    expect(state.field(livePreviewField).decorations.size).toBe(before);

    state = state.update({ effects: setComposing.of(false) }).state;
    expect(state.field(livePreviewField).decorations).toBeDefined();
    expect(rebuildStats.builds).toBe(1);
  });

  it("maps instead of rebuilding while the pointer is held", () => {
    let state = stateFor(generateShapedDoc(10 * 1024, "mixed"));
    state = state.update({ effects: setPointerHold.of(true) }).state;

    resetRebuildStats();
    state = state.update({
      changes: { from: 5, insert: "y" },
      selection: { anchor: 6 },
    }).state;
    expect(rebuildStats.builds).toBe(0);

    state = state.update({ effects: setPointerHold.of(false) }).state;
    expect(state.field(livePreviewField).decorations).toBeDefined();
    expect(rebuildStats.builds).toBe(1);
  });

  it("rebuilds on an explicit focus change", () => {
    resetRebuildStats();
    stateFor("plain text").update({
      effects: setPreviewFocus.of(true),
    });
    expect(rebuildStats.builds).toBe(1);
  });
});

describe("source mode", () => {
  it("emits no preview decorations; syntax highlighting is untouched", () => {
    const doc = generateShapedDoc(10 * 1024, "blocks");
    const state = createEditorState(doc, {
      extensions: [renderModeFacet.of("source"), livePreviewPlugin, ...widgets],
    });
    const build = buildPreviewWindow(
      state,
      { from: 0, to: Math.min(doc.length, 4000) },
      { hasFocus: false, budgetMs: 0 },
    );
    expect(build.decorations.size).toBe(0);
    expect(build.atomicRanges.size).toBe(0);
    expect(build.window.to).toBeLessThanOrEqual(doc.length);
  });
});

describe("unparsed window placeholder", () => {
  const doc = generateShapedDoc(64 * 1024, "blocks");

  function hasPlaceholder(state: EditorState, from: number, to: number) {
    const build = buildPreviewWindow(state, { from, to }, {
      hasFocus: false,
      budgetMs: 0,
    });
    let found = false;
    build.decorations.between(from, to, (_f, _t, deco) => {
      const widget = (deco.spec as { widget?: { constructor: { name: string } } })
        .widget;
      if (widget?.constructor.name === "UnparsedPlaceholderWidget") {
        found = true;
      }
    });
    return found;
  }

  it("reserves space for an unparsed window in reading mode only", () => {
    const reading = createEditorState(doc, {
      extensions: [renderModeFacet.of("reading"), livePreviewPlugin, ...widgets],
    });
    const live = createEditorState(doc, {
      extensions: [livePreviewPlugin, ...widgets],
    });
    expect(hasPlaceholder(reading, 0, doc.length)).toBe(true);
    expect(hasPlaceholder(live, 0, doc.length)).toBe(false);
  });
});

describe("inline tier", () => {
  it("builds only inline output and counts no block widget", () => {
    const doc =
      "prose **bold** #tag\n\n```mermaid\ngraph TD;\n```\n\n> [!note] Title\n> body\n";
    const state = stateFor(doc);
    const window = { from: 0, to: doc.length };

    resetRebuildStats();
    const all = buildPreviewWindow(state, window, { hasFocus: true });
    expect(rebuildStats.widgetRanges).toBeGreaterThan(0);

    resetRebuildStats();
    const inline = buildPreviewWindow(state, window, {
      hasFocus: true,
      tier: "inline",
    });
    // No block widget was constructed, so the block tier's count is not
    // duplicated.
    expect(rebuildStats.widgetRanges).toBe(0);
    expect(inline.blockDecorations.size).toBe(0);
    expect(inline.decorations.size).toBe(0);
    expect(inline.inlineDecorations.size).toBeGreaterThan(0);

    // The inline slice is exactly what the full walk produces for this state.
    const keys = (set: typeof all.inlineDecorations): string[] => {
      const out: string[] = [];
      set.between(0, 1e9, (from, to, deco) => {
        out.push(`${from}:${to}:${String(deco.spec.class ?? "")}`);
      });
      return out;
    };
    expect(keys(inline.inlineDecorations)).toEqual(keys(all.inlineDecorations));
  });
});
