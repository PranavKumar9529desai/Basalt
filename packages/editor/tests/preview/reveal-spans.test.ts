/**
 * Reveal spans on the block cache.
 *
 * A widget that is omitted while its source is revealed is absent from
 * `blockDecorations`, so a mapped set cannot notice the caret leaving it. The
 * walk records every reveal-eligible span instead, and the cache compares them
 * on selection changes. These tests read the rendered view: the widget comes
 * back when the caret leaves.
 */
import { describe, expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import {
  livePreviewField,
  livePreviewPlugin,
  rebuildPreview,
  setPreviewFocus,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { createEditorState } from "../_helpers/parse-markdown";

const widgets = commonBlockWidgetExtensions({
  runQuery: async () => ({ columns: [], rows: [] }) as never,
  onOpenLink: () => {},
  runTasksQuery: async () => ({ rows: [] }) as never,
});

/** Build a real view over a complete tree, windowed to the whole document. */
function mount(doc: string): EditorView {
  const state = createEditorState(doc, {
    extensions: [livePreviewPlugin, ...widgets],
  });
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
  view.dispatch({
    effects: [
      rebuildPreview.of(null),
      setPreviewWindow.of({
        window: { from: 0, to: doc.length },
        coverage: { from: 0, to: doc.length },
        mode: "window",
      }),
    ],
  });
  view.dispatch({ effects: setPreviewFocus.of(true) });
  return view;
}

function unmount(view: EditorView): void {
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

/** A block-tier widget replace covering any part of `[from, to]`. */
function widgetCovers(view: EditorView, from: number, to: number): boolean {
  let found = false;
  view.state
    .field(livePreviewField)
    .blockDecorations.between(from, to, (_from, _to, deco) => {
      if (deco.spec.widget !== undefined) found = true;
    });
  return found;
}

describe("reveal spans re-render omitted widgets", () => {
  it("re-renders a horizontal rule after the caret leaves its line", () => {
    const doc = "intro\n\n---\n\ntail";
    const view = mount(doc);
    try {
      view.dispatch({ selection: { anchor: doc.indexOf("---") + 1 } });
      expect(view.dom.querySelector(".cm-live-hr")).toBeNull();

      view.dispatch({ selection: { anchor: doc.indexOf("tail") } });
      expect(view.dom.querySelector(".cm-live-hr")).not.toBeNull();
    } finally {
      unmount(view);
    }
  });

  it("keeps the horizontal rule rendered during a non-empty selection on its line", () => {
    const doc = "intro\n\n---\n\ntail";
    const view = mount(doc);
    try {
      const hr = doc.indexOf("---");
      view.dispatch({ selection: { anchor: hr, head: hr + 3 } });
      expect(view.dom.querySelector(".cm-live-hr")).not.toBeNull();
    } finally {
      unmount(view);
    }
  });

  it("re-renders inline math after the caret leaves the math span", () => {
    const doc = "text $x$ more";
    const view = mount(doc);
    try {
      view.dispatch({ selection: { anchor: doc.indexOf("$x$") + 1 } });
      expect(view.dom.querySelector(".cm-math-inline")).toBeNull();

      view.dispatch({ selection: { anchor: doc.length } });
      expect(view.dom.querySelector(".cm-math-inline")).not.toBeNull();
    } finally {
      unmount(view);
    }
  });

  it("re-renders a mermaid block after the caret leaves the fence", () => {
    const doc = "```mermaid\ngraph TD;\nA-->B;\n```\n\ntail";
    const view = mount(doc);
    try {
      const fenceFrom = doc.indexOf("```mermaid");
      const fenceTo = doc.indexOf("```", fenceFrom + 3) + 3;

      view.dispatch({ selection: { anchor: fenceFrom + 12 } });
      expect(widgetCovers(view, fenceFrom, fenceTo)).toBe(false);

      view.dispatch({ selection: { anchor: doc.indexOf("tail") } });
      expect(widgetCovers(view, fenceFrom, fenceTo)).toBe(true);
    } finally {
      unmount(view);
    }
  });

  it("re-renders a callout header after the caret leaves its line", () => {
    const doc = "> [!note] Title\n> body\n\ntail";
    const view = mount(doc);
    try {
      view.dispatch({ selection: { anchor: 2 } });
      expect(view.dom.querySelector(".cm-callout-header")).toBeNull();

      view.dispatch({ selection: { anchor: doc.indexOf("tail") } });
      expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    } finally {
      unmount(view);
    }
  });
});
