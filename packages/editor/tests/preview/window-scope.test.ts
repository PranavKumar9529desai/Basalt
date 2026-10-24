/**
 * The window contract: a build must be a function of what is visible, never of
 * document length. These are the tests that fail when someone reintroduces a
 * document-wide walk (including via `tree.iterate({from,to})`, which still
 * visits every sibling).
 */
import { describe, expect, it } from "vitest";
import type { EditorState } from "@codemirror/state";
import { EditorState as State } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { createEditorState } from "../_helpers/parse-markdown";
import { generateShapedDoc } from "../../src/perf/layout-probe";
import { iterateWindow } from "../../src/preview/collector/window";
import {
  buildPreviewState,
  buildPreviewWindow,
} from "../../src/preview/collector";
import {
  livePreviewField,
  livePreviewPlugin,
  previewBuildModeFacet,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";

const widgets = commonBlockWidgetExtensions({
  runQuery: async () => ({ columns: [], rows: [] }) as never,
  onOpenLink: () => {},
  runTasksQuery: async () => ({ rows: [] }) as never,
});

function stateFor(doc: string): EditorState {
  return createEditorState(doc, {
    extensions: [livePreviewPlugin, ...widgets],
  });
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
  it("decorates exactly the window handed to it", () => {
    const doc = generateShapedDoc(100 * 1024, "blocks");
    const state = stateFor(doc);
    const view = new EditorView({ state, parent: document.body });
    const window = windowLines(view.state, 40, 90);
    resetRebuildStats();
    view.dispatch({
      effects: setPreviewWindow.of({ window, mode: "window" }),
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
