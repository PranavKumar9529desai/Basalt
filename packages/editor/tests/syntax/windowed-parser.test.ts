import { describe, expect, it } from "vitest";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createBasaltGrammar } from "../../src/syntax/registry";
import { windowedMarkdown } from "../../src/syntax/windowed-parser";

const MARKER = "# In Window";
function fixture(): { text: string; markerPos: number; viewportFrom: number } {
  const prefix = Array.from({ length: 3500 }, (_, i) => `plain line ${i}`).join("\n") + "\n";
  const tail = Array.from({ length: 500 }, (_, i) => `tail line ${i}`).join("\n");
  const text = prefix + MARKER + "\n" + tail;
  return {
    text,
    markerPos: prefix.length + 2,
    viewportFrom: prefix.length - 500,
  };
}

function grammar() {
  return windowedMarkdown({
    base: markdownLanguage,
    extensions: createBasaltGrammar(),
  });
}

function mount(text: string, viewportFrom: number): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({ doc: text, extensions: [grammar()] }),
    parent,
  });
  Object.defineProperty(view, "viewport", {
    configurable: true,
    get: () => ({ from: viewportFrom, to: text.length }),
  });
  view.dispatch({ selection: { anchor: 0 } });
  return view;
}

function unmount(view: EditorView): void {
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

describe("viewport-bounded syntax parse", () => {
  it("resolves syntax inside the bounded tree", () => {
    const { text, markerPos, viewportFrom } = fixture();
    const view = mount(text, viewportFrom);
    try {
      view.dispatch({
        changes: { from: text.length, insert: "x" },
        selection: { anchor: text.length + 1 },
      });

      const tree = ensureSyntaxTree(view.state, markerPos + 10, 5000);
      expect(tree).not.toBeNull();
      expect(tree!.resolveInner(markerPos, 1).name).toBe("ATXHeading1");
    } finally {
      unmount(view);
    }
  });

  it("keeps explicit full-document parses unbounded", () => {
    const { text, viewportFrom } = fixture();
    const view = mount(text, viewportFrom);
    try {
      view.dispatch({
        changes: { from: text.length, insert: "x" },
        selection: { anchor: text.length + 1 },
      });

      const full = ensureSyntaxTree(view.state, view.state.doc.length, 5000);
      expect(full).not.toBeNull();
      expect(full!.length).toBe(view.state.doc.length);
    } finally {
      unmount(view);
    }
  });

  it("leaves parses without a view unbounded", () => {
    const { text } = fixture();
    const state = EditorState.create({ doc: text, extensions: [grammar()] });
    const full = ensureSyntaxTree(state, text.length, 5000);
    expect(full).not.toBeNull();
    expect(full!.length).toBe(text.length);
  });
});
