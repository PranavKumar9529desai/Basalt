import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { createBasaltGrammar } from "../../src/syntax/registry";
import {
  clearFormatting,
  formatBold,
  formatHeading,
  formatHighlight,
  formatItalic,
  formatStrikethrough,
  findHighlightNode,
  highlightColorAt,
  isFormatActive,
  isOpeningHighlightDelimiter,
  trimSelectionBounds,
} from "../../src/input/formatting";

function createEditor(doc: string, from = 0, to = from): EditorView {
  const state = EditorState.create({
    doc,
    selection: { anchor: from, head: to },
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: createBasaltGrammar(),
      }),
    ],
  });
  return new EditorView({ state });
}

describe("trimSelectionBounds", () => {
  it("trims surrounding whitespace from selection", () => {
    const doc = { sliceString: (f: number, t: number) => "  hello world  ".slice(f, t) };
    const trimmed = trimSelectionBounds(doc, 0, 15);
    expect(trimmed).toEqual({ from: 2, to: 13 });
  });

  it("leaves whitespace-free selections unchanged", () => {
    const doc = { sliceString: (f: number, t: number) => "hello".slice(f, t) };
    const trimmed = trimSelectionBounds(doc, 0, 5);
    expect(trimmed).toEqual({ from: 0, to: 5 });
  });
});

describe("AST-driven inline formatting", () => {
  it("wraps plain text selection with italic delimiters", () => {
    const view = createEditor("hello world", 0, 5);
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("*hello* world");
  });

  it("trims trailing whitespace before applying italic so delimiters flank text", () => {
    const view = createEditor("hello world", 0, 6); // "hello "
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("*hello* world");
  });

  it("italicizes text inside existing bold without corrupting bold asterisks", () => {
    const view = createEditor("**bold text**", 2, 11); // "bold text"
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("***bold text***");
  });

  it("unwraps italic from nested bold-italic without removing bold asterisks", () => {
    const view = createEditor("***bold italic***", 3, 14); // "bold italic"
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("**bold italic**");
  });

  it("unwraps bold from nested bold-italic without removing italic asterisks", () => {
    const view = createEditor("***bold italic***", 3, 14); // "bold italic"
    formatBold(view);
    expect(view.state.doc.toString()).toBe("*bold italic*");
  });

  it("unwraps italic when selection itself includes delimiters", () => {
    const view = createEditor("*italic*", 0, 8);
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("italic");
  });

  it("unwraps underscore italic correctly", () => {
    const view = createEditor("_italic_", 0, 8);
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("italic");
  });

  it("formats word under collapsed caret", () => {
    const view = createEditor("hello world", 2, 2); // caret at he|llo
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("*hello* world");
  });

  it("inserts empty delimiter pair on blank line with collapsed caret", () => {
    const view = createEditor("", 0, 0);
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("**");
    expect(view.state.selection.main.from).toBe(1);
  });

  it("formats strikethrough and highlight", () => {
    const view = createEditor("strikethrough and highlight", 0, 13);
    formatStrikethrough(view);
    expect(view.state.doc.toString()).toBe("~~strikethrough~~ and highlight");

    const view2 = createEditor("highlight this", 0, 9);
    formatHighlight(view2);
    expect(view2.state.doc.toString()).toBe("==highlight== this");
  });
  it("formats colored highlight when a color is provided", () => {
    const view = createEditor("colored highlight", 0, 7);
    formatHighlight(view, "red");
    expect(view.state.doc.toString()).toBe("==🔴colored== highlight");
  });

  it("swaps color on an already-highlighted span", () => {
    const view = createEditor("==🔴red text==", 4, 12);
    formatHighlight(view, "green");
    expect(view.state.doc.toString()).toBe("==🟢red text==");
  });

  it("clears the marker for the default color without unwrapping", () => {
    const view = createEditor("==🔴red text==", 4, 12);
    formatHighlight(view, "default");
    expect(view.state.doc.toString()).toBe("==red text==");
  });

  it("reads the color stored on a highlight", () => {
    const state = EditorState.create({
      doc: "==🔵blue== and ==plain==",
      extensions: [markdown({ base: markdownLanguage, extensions: createBasaltGrammar() })],
    });
    expect(highlightColorAt(state, 4)).toBe("blue");
    expect(highlightColorAt(state, 20)).toBe("default");
  });

  it("ignores == delimiters inside inline code when counting pairs", () => {
    const doc = "`==` ==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    // The `==` inside the code span is text; the typed pair is the first
    // delimiter on the line and therefore opens a highlight.
    expect(isOpeningHighlightDelimiter(state, doc.length - 1)).toBe(true);
  });

  it("treats a caret just after the closing == as inside the highlight", () => {
    const state = EditorState.create({
      doc: "==🔴red==",
      extensions: [markdown({ base: markdownLanguage, extensions: createBasaltGrammar() })],
    });
    expect(findHighlightNode(state, "==🔴red==".length)?.from).toBe(0);
  });


  it("italicizes entire selected bold text into bold-italic without stripping bold", () => {
    const view = createEditor("**entire bold**", 0, 15); // entire token selected
    formatItalic(view);
    expect(view.state.doc.toString()).toBe("***entire bold***");
  });


  it("cycles heading levels", () => {
    const view = createEditor("Header text", 0, 0);
    formatHeading(view);
    expect(view.state.doc.toString()).toBe("# Header text");
    formatHeading(view);
    expect(view.state.doc.toString()).toBe("## Header text");
    formatHeading(view);
    expect(view.state.doc.toString()).toBe("### Header text");
    formatHeading(view);
    expect(view.state.doc.toString()).toBe("Header text");
  });

  it("detects active formatting status via isFormatActive", () => {
    const view = createEditor("*italic* **bold**", 2, 4);
    expect(isFormatActive(view.state, "italic")).toBe(true);
    expect(isFormatActive(view.state, "bold")).toBe(false);
  });

  it("clears formatting marks within selection", () => {
    const view = createEditor("*italic* and **bold** and ~~strike~~", 0, 36);
    clearFormatting(view);
    expect(view.state.doc.toString()).toBe("italic and bold and strike");
  });
});
