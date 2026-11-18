import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { createBasaltGrammar } from "../../src/syntax/registry";
import {
  clearFormatting,
  formatBold,
  formatComment,
  formatHeading,
  formatHighlight,
  formatItalic,
  formatStrikethrough,
  findHighlightNode,
  highlightColorAt,
  isFormatActive,
  isHighlightBlockedAt,
  isOpeningHighlightDelimiter,
  trimSelectionBounds,
} from "../../src/input/formatting";
import {
  blockTypeOfLine,
  setBody,
  setHeading,
  toggleBulletList,
  toggleNumberedList,
  toggleQuote,
  toggleTaskList,
} from "../../src/input/formatting-block";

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

  it("counts delimiters in the paragraph, not just the line", () => {
    const doc = "==a\n==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    // The closer starts its own line, but it closes the opener above it.
    expect(isOpeningHighlightDelimiter(state, state.doc.line(2).from)).toBe(
      false,
    );
  });

  it("stays line-scoped after a blank line", () => {
    const doc = "==a==\n\n==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    // A blank line ends the block: the pair begins a new highlight.
    expect(isOpeningHighlightDelimiter(state, state.doc.line(3).from)).toBe(
      true,
    );
  });

  it("counts from the pair's own block, not the block above it", () => {
    // A heading is not the paragraph that follows it; the `==` in the heading
    // must not make the first pair of the new paragraph look like a closer.
    const doc = "# a == b\n==text";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isOpeningHighlightDelimiter(state, state.doc.line(2).from)).toBe(
      true,
    );
  });

  it("counts from the pair's own block after a fenced block", () => {
    const doc = "```\n==\n```\n==text";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isOpeningHighlightDelimiter(state, state.doc.line(4).from)).toBe(
      true,
    );
  });

  it("does not treat a pair right after inline code as inside it", () => {
    const doc = "`a`==b==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isOpeningHighlightDelimiter(state, 3)).toBe(true);
    expect(isOpeningHighlightDelimiter(state, 6)).toBe(false);
  });

  it("ignores an escaped delimiter run", () => {
    const doc = "\\==a then ==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isOpeningHighlightDelimiter(state, doc.lastIndexOf("=="))).toBe(true);
  });

  it("ignores delimiters inside a wikilink label", () => {
    const doc = "[[a==b]] then ==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isOpeningHighlightDelimiter(state, doc.lastIndexOf("=="))).toBe(true);
  });

  it("counts from the paragraph inside a blockquote", () => {
    const doc = "> ==x==\n> ==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    // The pair above is matched, so the next pair opens a new highlight.
    expect(isOpeningHighlightDelimiter(state, doc.lastIndexOf("=="))).toBe(
      true,
    );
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

  it("wraps a multi-line selection in one colored highlight", () => {
    const doc = "line one\nline two";
    const view = createEditor(doc, 0, doc.length);
    formatHighlight(view, "blue");
    const written = view.state.doc.toString();
    expect(written).toBe("==🔵line one\nline two==");
    const state = view.state;
    ensureSyntaxTree(state, state.doc.length);
    // One highlight, not one per line.
    expect(findHighlightNode(state, 4)?.to).toBe(written.length);
    expect(highlightColorAt(state, 5)).toBe("blue");
  });

  it("rewrites the color marker of a multi-line highlight in place", () => {
    const doc = "==🟡a\nb\n==";
    const view = createEditor(doc, 4);
    ensureSyntaxTree(view.state, doc.length);
    formatHighlight(view, "green");
    expect(view.state.doc.toString()).toBe("==🟢a\nb\n==");
  });

  it("unwraps a multi-line highlight without leaving its markers", () => {
    const doc = "==🟡a\nb\n==";
    const view = createEditor(doc, 0, doc.length);
    ensureSyntaxTree(view.state, doc.length);
    formatHighlight(view);
    expect(view.state.doc.toString()).toBe("a\nb\n");
  });

  it("refuses to wrap a highlight across a blank line", () => {
    const doc = "a\n\nb";
    const view = createEditor(doc, 0, doc.length);
    expect(formatHighlight(view, "blue")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("refuses to wrap a range that only partly covers highlights", () => {
    const doc = "==a==\n==b==";
    const view = createEditor(doc, 0, doc.length);
    expect(formatHighlight(view, "blue")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("refuses to wrap across a block boundary without a blank line", () => {
    const doc = "# H\nbody";
    const view = createEditor(doc, 0, doc.length);
    expect(formatHighlight(view, "blue")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    const list = "- a\n- b";
    const listView = createEditor(list, 0, list.length);
    expect(formatHighlight(listView, "blue")).toBe(false);
    expect(listView.state.doc.toString()).toBe(list);
  });

  it("blocks a position at the end of an unclosed fence", () => {
    const doc = "```\n==";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isHighlightBlockedAt(state, doc.length)).toBe(true);
  });

  it("blocks only positions strictly inside opaque syntax", () => {
    const doc = "`a`";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
      ],
    });
    ensureSyntaxTree(state, doc.length);
    expect(isHighlightBlockedAt(state, 0)).toBe(false); // before the span
    expect(isHighlightBlockedAt(state, 1)).toBe(true); // between the backticks
    expect(isHighlightBlockedAt(state, 2)).toBe(true); // on the closing backtick
    expect(isHighlightBlockedAt(state, 3)).toBe(false); // after the span
  });
});

describe("block type", () => {
  it("classifies the caret's line", () => {
    expect(blockTypeOfLine("plain text")).toEqual({ kind: "paragraph" });
    expect(blockTypeOfLine("### Title")).toEqual({ kind: "heading", level: 3 });
    expect(blockTypeOfLine("- item")).toEqual({ kind: "bullet-list" });
    expect(blockTypeOfLine("1. item")).toEqual({ kind: "numbered-list" });
    expect(blockTypeOfLine("- [x] done")).toEqual({ kind: "task-list" });
    expect(blockTypeOfLine("> quoted")).toEqual({ kind: "quote" });
  });

  it("keeps the blockquote chain when converting inside a quote", () => {
    const view = createEditor("> plain");
    expect(setHeading(view, 2)).toBe(true);
    expect(view.state.doc.toString()).toBe("> ## plain");

    expect(setBody(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> plain");
  });
});

describe("block setters", () => {
  it("rewrites a heading level instead of cycling", () => {
    const view = createEditor("# Title");
    expect(setHeading(view, 4)).toBe(true);
    expect(view.state.doc.toString()).toBe("#### Title");
  });

  it("toggles bullet and numbered lists in place", () => {
    const view = createEditor("1. one");
    expect(toggleBulletList(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- one");

    expect(toggleNumberedList(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("1. one");

    expect(toggleBulletList(view)).toBe(true);
    expect(toggleBulletList(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("one");
  });

  it("turns bullets into tasks and tasks back into bullets", () => {
    const view = createEditor("- item");
    expect(toggleTaskList(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- [ ] item");

    expect(toggleTaskList(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- item");
  });

  it("adds and removes one quote level across the selection", () => {
    const view = createEditor("one\ntwo", 0, 7);
    expect(toggleQuote(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> one\n> two");

    expect(toggleQuote(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("one\ntwo");
  });
});

describe("comment formatting", () => {
  it("wraps and unwraps %%", () => {
    const view = createEditor("note", 0, 4);
    expect(formatComment(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("%%note%%");

    expect(formatComment(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("note");
  });
});
