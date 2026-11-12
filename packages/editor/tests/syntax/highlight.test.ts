/**
 * Tier 1 — grammar tests for the ==highlight== Lezer extension
 * (`src/syntax/highlight.ts`).
 *
 * Behavior contract (from source):
 *  - `==text==` parses to a `Highlight` node with two `HighlightMark` children
 *    (the opening `==` and closing `==`).
 *  - Inline parsing is scoped to one leaf block, so a highlight spans soft line
 *    breaks inside a paragraph and stops at a blank line (ADR-103).
 *  - A line of exactly two `=` is never a setext underline, so a closer on its
 *    own line stays the highlight's closer.
 *  - Runs BEFORE the Emphasis parser.
 *
 * Note (from probing): `====` (4 equals, no inner text) DOES produce a
 * Highlight — the delimiter engine pairs the two delimiters, not the text
 * between them.
 */
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../_helpers";

function nodesOfType(
  tree: ReturnType<typeof parseMarkdown>["tree"],
  name: string,
) {
  const found: { from: number; to: number }[] = [];
  tree.iterate({
    enter(node) {
      if (node.name === name) {
        found.push({ from: node.from, to: node.to });
        return false;
      }
    },
  });
  return found;
}

function highlightInner(
  tree: ReturnType<typeof parseMarkdown>["tree"],
  state: ReturnType<typeof parseMarkdown>["state"],
): string[] {
  const inner: string[] = [];
  tree.iterate({
    enter(node) {
      if (node.name === "Highlight") {
        inner.push(state.doc.sliceString(node.from + 2, node.to - 2));
        return false;
      }
    },
  });
  return inner;
}

describe("highlightExtension", () => {
  it("parses ==text== into a Highlight node with two marks", () => {
    const { tree } = parseMarkdown("==highlighted==");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(1);
    expect(nodesOfType(tree, "HighlightMark")).toHaveLength(2);
  });

  it("extracts the inner text between the == delimiters", () => {
    const { tree, state } = parseMarkdown("==highlighted==");
    expect(highlightInner(tree, state)).toEqual(["highlighted"]);
  });

  it("parses a highlight embedded inside a paragraph", () => {
    const { tree, state } = parseMarkdown("text ==hl== more");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(1);
    expect(highlightInner(tree, state)).toEqual(["hl"]);
  });

  it("skips unclosed == with no closing delimiter", () => {
    const { tree } = parseMarkdown("==unclosed");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(0);
  });

  it("spans soft line breaks inside one paragraph", () => {
    const { tree, state } = parseMarkdown("==a\nb==");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(1);
    expect(highlightInner(tree, state)).toEqual(["a\nb"]);
  });

  it("pairs a closer that sits alone on its own line", () => {
    const doc = "==🟡 color\nmulti line text\nmulti line text\n==";
    const { tree, state } = parseMarkdown(doc);
    const highlights = nodesOfType(tree, "Highlight");
    expect(highlights).toEqual([{ from: 0, to: doc.length }]);
    expect(nodesOfType(tree, "HighlightMark")).toHaveLength(2);
    // The closer starts line 4, so line 3's line break is inside the span.
    expect(highlightInner(tree, state)).toEqual([
      "🟡 color\nmulti line text\nmulti line text\n",
    ]);
  });

  it("does not span a blank line", () => {
    // A blank line ends the leaf, so each paragraph keeps one unpaired `==`.
    const { tree } = parseMarkdown("==a\n\nb==");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(0);
  });

  it("never treats a line of exactly two = as a setext underline", () => {
    const twoEquals = parseMarkdown("text\n==").tree;
    expect(nodesOfType(twoEquals, "SetextHeading1")).toHaveLength(0);
    expect(nodesOfType(twoEquals, "HeaderMark")).toHaveLength(0);

    // One `=` and three-or-more stay setext underlines.
    expect(nodesOfType(parseMarkdown("text\n=").tree, "SetextHeading1")).toHaveLength(
      1,
    );
    expect(
      nodesOfType(parseMarkdown("text\n===").tree, "SetextHeading1"),
    ).toHaveLength(1);
  });

  it("parses multiple highlights on one line", () => {
    const { tree, state } = parseMarkdown("==a== ==b==");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(2);
    expect(highlightInner(tree, state)).toEqual(["a", "b"]);
  });

  it("treats ==== as an empty highlight (closer found, no inner text)", () => {
    // Documented quirk: matches the source's scan-for-closer behavior.
    const { tree } = parseMarkdown("====");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(1);
  });

  it("produces exactly one HighlightMark at start and end", () => {
    const { tree, state } = parseMarkdown("==x==");
    const marks = nodesOfType(tree, "HighlightMark").map((m) =>
      state.doc.sliceString(m.from, m.to),
    );
    expect(marks).toEqual(["==", "=="]);
  });

  it("parses nested inline elements like math and wikilinks inside highlights", () => {
    const { tree } = parseMarkdown("==important $E = mc^2$ formula==");
    expect(nodesOfType(tree, "Highlight")).toHaveLength(1);
    expect(nodesOfType(tree, "InlineMath")).toHaveLength(1);
  });
});
