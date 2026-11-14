/**
 * Tier 2 — preview handler tests for `src/preview/mark-hiding.ts`
 * (`handleMarkHidingNode`).
 *
 * Behavior contract (from source):
 *  - HIDE_MARKS = base marker node types (HeaderMark, QuoteMark, LinkMark,
 *    EmphasisMark, CodeMark, HighlightMark, StrikethroughMark) plus the
 *    delimiters Basalt syntaxes declare via the syntax registry (WikiLinkMark,
 *    EmbedMark — ADR-026).
 *  - On the ACTIVE (focused) line: mark the marker as muted
 *    (cm-live-block-mark for HeaderMark/QuoteMark incl. trailing space;
 *    cm-live-inline-mark for the rest).
 *  - On any NON-active line — and everywhere in a blurred pane, whose
 *    selection never reveals: conceal the marker with a widget-less replace
 *    (`collector.hides`); HeaderMark and QuoteMark also absorb the trailing
 *    space.
 */
import { describe, expect, it } from "vitest";
import {
  HIDE_MARKS,
  handleEscapeNode,
  handleMarkHidingNode,
} from "../../src/preview/mark-hiding";
import { makeContext, makeUnfocusedContext } from "../_helpers/mock-context";
import { makeCollector } from "../_helpers";
import type { SyntaxNodeRef } from "@lezer/common";

function nodeRef(
  from: number,
  to: number,
  name: string,
  parent?: { from: number; to: number; name: string },
): SyntaxNodeRef {
  const nodeObj: {
    from: number;
    to: number;
    type: { name: string };
    parent?: { from: number; to: number; type: { name: string } };
  } = { from, to, type: { name } };
  if (parent) {
    nodeObj.parent = {
      from: parent.from,
      to: parent.to,
      type: { name: parent.name },
    };
  }
  return {
    from,
    to,
    type: { name } as SyntaxNodeRef["type"],
    node: nodeObj,
  } as unknown as SyntaxNodeRef;
}

describe("HIDE_MARKS", () => {
  it("contains the expected marker node types", () => {
    expect([...HIDE_MARKS].sort()).toEqual([
      "BlockMathMark",
      "CodeMark",
      "EmbedMark",
      "EmphasisMark",
      "FootnoteMark",
      "HeaderMark",
      "HighlightMark",
      "InlineMathMark",
      "LinkMark",
      "QuoteMark",
      "StrikethroughMark",
      "WikiLinkMark",
    ]);
  });
});

describe("handleMarkHidingNode on the active line", () => {
  it("mutes the HeaderMark and its trailing space (cm-live-block-mark)", () => {
    // doc: "#Headers" ; HeaderMark = "#" at 0..1, trailing space at 1
    const { ctx } = makeContext("# Headers", { headPos: 0 });
    const collector = makeCollector();
    const handled = handleMarkHidingNode(
      nodeRef(0, 1, "HeaderMark"),
      ctx,
      collector,
    );
    expect(handled).toBe(true);
    // skipTrailingSpaces extends to index 2 (the space)
    expect(collector.marks).toEqual([
      { from: 0, to: 2, className: "cm-live-block-mark" },
    ]);
  });

  it("mutes the QuoteMark and its trailing space", () => {
    const { ctx } = makeContext("> quote", { headPos: 2 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "QuoteMark"), ctx, collector);
    expect(collector.marks).toEqual([
      { from: 0, to: 2, className: "cm-live-block-mark" },
    ]);
  });

  it("mutes an inline marker without trailing space (cm-live-inline-mark)", () => {
    // Active line, EmphasisMark "*" at 0..1
    const { ctx } = makeContext("*text*", { headPos: 0 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "EmphasisMark"), ctx, collector);
    expect(collector.marks).toEqual([
      { from: 0, to: 1, className: "cm-live-inline-mark" },
    ]);
  });

  it("mutes a LinkMark / CodeMark the same way", () => {
    const { ctx } = makeContext("[a](b)", { headPos: 0 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "LinkMark"), ctx, collector);
    expect(collector.marks).toEqual([
      { from: 0, to: 1, className: "cm-live-inline-mark" },
    ]);
  });

  it("keeps inline markers hidden when cursor is on the line but outside the formatting span (zero jitter)", () => {
    // Line: "**bold** plain text", cursor at offset 15 (inside "plain")
    const { ctx } = makeContext("**bold** plain text", { headPos: 15 });
    const collector = makeCollector();
    // EmphasisMark at 0..2 with parent StrongEmphasis at 0..8
    const markNode = nodeRef(0, 2, "EmphasisMark", {
      from: 0,
      to: 8,
      name: "StrongEmphasis",
    });
    handleMarkHidingNode(markNode, ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 2 }]);
  });

  it("reveals inline markers when cursor enters the formatting span", () => {
    // Line: "**bold** plain text", cursor at offset 4 (inside "bold")
    const { ctx } = makeContext("**bold** plain text", { headPos: 4 });
    const collector = makeCollector();
    const markNode = nodeRef(0, 2, "EmphasisMark", {
      from: 0,
      to: 8,
      name: "StrongEmphasis",
    });
    handleMarkHidingNode(markNode, ctx, collector);
    expect(collector.marks).toEqual([
      { from: 0, to: 2, className: "cm-live-inline-mark" },
    ]);
  });

  it("reveals delimiters in a multiline formatted span even on non-active line when cursor intersects span", () => {
    // Multiline: "**line1\nline2**", cursor at offset 4 (on line 1, inside span [0, 15])
    const { ctx } = makeContext("**line1\nline2**", { headPos: 4 });
    const collector = makeCollector();
    // Closing mark on line 2 (offset 13..15) with parent StrongEmphasis from 0..15
    const closingMark = nodeRef(13, 15, "EmphasisMark", {
      from: 0,
      to: 15,
      name: "StrongEmphasis",
    });
    handleMarkHidingNode(closingMark, ctx, collector);
    expect(collector.marks).toEqual([
      { from: 13, to: 15, className: "cm-live-inline-mark" },
    ]);
  });
});

describe("handleMarkHidingNode on a non-active line", () => {
  it("conceals the HeaderMark and trailing space", () => {
    // cursor on line 2 (offset 10) -> line 1 is not active
    const { ctx } = makeContext("# Headers\nbody", { headPos: 10 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "HeaderMark"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 2 }]);
  });

  it("hides a QuoteMark and its trailing space", () => {
    const { ctx } = makeContext("> quote\nbody", { headPos: 10 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "QuoteMark"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 2 }]);
  });

  it("hides an inline marker without trailing space", () => {
    const { ctx } = makeContext("**bold**\nbody", { headPos: 10 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 2, "EmphasisMark"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 2 }]);
  });
});

describe("handleMarkHidingNode unfocused", () => {
  it("conceals markers when the editor is unfocused (activeLine null)", () => {
    const { ctx } = makeUnfocusedContext("# heading");
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "HeaderMark"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 2 }]);
  });

  it("never reveals an inline delimiter for a blurred selection inside the span", () => {
    // "**bold**": the caret sits inside the span, but the pane is blurred — a
    // background split keeps the rendered presentation.
    const { ctx } = makeUnfocusedContext("**bold** plain", { headPos: 4 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(0, 2, "EmphasisMark", { from: 0, to: 8, name: "StrongEmphasis" }),
      ctx,
      collector,
    );
    expect(collector.hides).toEqual([{ from: 0, to: 2 }]);
    expect(collector.marks).toEqual([]);
  });
});

describe("handleMarkHidingNode multi-line highlight closer", () => {
  // "==🟡 a\nb\n==" — closer mark [9, 11] alone on line 3, parent Highlight 0..11.
  const doc = "==🟡 a\nb\n==";
  const closer = () => nodeRef(9, 11, "HighlightMark", { from: 0, to: 11, name: "Highlight" });

  it("collapses the line break and the closer when the caret is inside the span", () => {
    // Caret on line 2: inside the highlight, but not on the closer's line.
    const { ctx } = makeContext(doc, { headPos: 7 });
    const collector = makeCollector();
    expect(handleMarkHidingNode(closer(), ctx, collector)).toBe(true);
    expect(collector.marks).toEqual([]);
    expect(collector.replaces).toHaveLength(1);
    expect(collector.replaces[0]).toMatchObject({
      from: 8,
      to: 11,
      block: false,
      atomic: false,
    });
  });

  it("reveals the closer while the caret is on its line", () => {
    const { ctx } = makeContext(doc, { headPos: 9 });
    const collector = makeCollector();
    handleMarkHidingNode(closer(), ctx, collector);
    expect(collector.marks).toEqual([
      { from: 9, to: 11, className: "cm-live-inline-mark" },
    ]);
    expect(collector.replaces).toHaveLength(0);
  });

  it("collapses the line break in an unfocused editor (reading mode)", () => {
    const { ctx } = makeUnfocusedContext(doc);
    const collector = makeCollector();
    handleMarkHidingNode(closer(), ctx, collector);
    expect(collector.marks).toEqual([]);
    expect(collector.replaces).toHaveLength(1);
  });

  it("keeps hiding a single-line highlight's closer", () => {
    const { ctx } = makeContext("==a== b", { headPos: 6 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(3, 5, "HighlightMark", { from: 0, to: 5, name: "Highlight" }),
      ctx,
      collector,
    );
    expect(collector.hides).toEqual([{ from: 3, to: 5 }]);
    expect(collector.replaces).toHaveLength(0);
  });

  it("collapses the whole closer line, trailing spaces included", () => {
    // "==a\nb\n==  " — closer [6, 8], line 3 [6, 10].
    const doc = "==a\nb\n==  ";
    const { ctx } = makeContext(doc, { headPos: 4 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(6, 8, "HighlightMark", { from: 0, to: 10, name: "Highlight" }),
      ctx,
      collector,
    );
    expect(collector.replaces).toHaveLength(1);
    expect(collector.replaces[0]).toMatchObject({ from: 5, to: 10 });
  });

  it("collapses a closer that carries a blockquote prefix", () => {
    // "> ==a\n> b\n> ==" — closer [12, 14], closer line [10, 14].
    const doc = "> ==a\n> b\n> ==";
    const { ctx } = makeContext(doc, { headPos: 7 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(12, 14, "HighlightMark", { from: 2, to: 14, name: "Highlight" }),
      ctx,
      collector,
    );
    expect(collector.replaces).toHaveLength(1);
    expect(collector.replaces[0]).toMatchObject({ from: 9, to: 14 });
  });

  it("keeps the closer collapsed while a selection clears the active line", () => {
    // ADR-061: `activeLine` is null during a selection; the caret sits on the
    // closer's own line but the block must not reflow mid-drag.
    const doc = "==a\nb\n==";
    const { ctx } = makeUnfocusedContext(doc, { headPos: 6 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(6, 8, "HighlightMark", { from: 0, to: 8, name: "Highlight" }),
      ctx,
      collector,
    );
    expect(collector.marks).toEqual([]);
    expect(collector.replaces).toHaveLength(1);
  });

  it("hides a closer that shares its line with text", () => {
    // "==a\nb==" — closer [5, 7], caret on line 1.
    const doc = "==a\nb==";
    const { ctx } = makeContext(doc, { headPos: 1 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(5, 7, "HighlightMark", { from: 0, to: 7, name: "Highlight" }),
      ctx,
      collector,
    );
    expect(collector.hides).toEqual([{ from: 5, to: 7 }]);
  });

  it("hides a multi-line opener while the caret is on another line", () => {
    // "==🟡 a\nb==" — opener [0, 2], caret on line 2.
    const doc = "==🟡 a\nb==";
    const { ctx } = makeContext(doc, { headPos: 8 });
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(0, 2, "HighlightMark", { from: 0, to: 9, name: "Highlight" }),
      ctx,
      collector,
    );
    // The color emoji is absorbed with the opening pair.
    expect(collector.hides).toEqual([{ from: 0, to: 4 }]);
  });
});

describe("handleMarkHidingNode marker-only heading line", () => {
  // A marker-only line is never concealed: it stays raw text so an otherwise
  // empty heading remains visible and clickable.
  it("leaves a marker-only heading raw on a non-active line", () => {
    const { ctx } = makeContext("###\nbody", { headPos: 4 });
    const collector = makeCollector();
    const handled = handleMarkHidingNode(
      nodeRef(0, 3, "HeaderMark"),
      ctx,
      collector,
    );
    expect(handled).toBe(true);
    expect(collector.marks).toHaveLength(0);
  });

  it("leaves a marker-only heading raw on the active line too", () => {
    const { ctx } = makeContext("###", { headPos: 0 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 3, "HeaderMark"), ctx, collector);
    expect(collector.marks).toHaveLength(0);
  });

  it("leaves a marker-only heading raw when the line has trailing spaces", () => {
    const { ctx } = makeContext("##   \nbody", { headPos: 6 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 2, "HeaderMark"), ctx, collector);
    expect(collector.marks).toHaveLength(0);
  });

  it("still hides a marker that shares its line with content", () => {
    const { ctx } = makeContext("### text\nbody", { headPos: 9 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 3, "HeaderMark"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 4 }]);
  });

  it("does not apply the marker-only rule to QuoteMark", () => {
    // `>` alone is a separate rule — keep the existing concealment here.
    const { ctx } = makeContext(">\nbody", { headPos: 2 });
    const collector = makeCollector();
    handleMarkHidingNode(nodeRef(0, 1, "QuoteMark"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 1 }]);
  });
});

describe("handleEscapeNode", () => {
  // The backslash is concealed, the escaped character stays visible, and the
  // backslash reappears while the cursor is on its line.
  it("hides only the backslash on a non-active line", () => {
    const { ctx } = makeContext("a \\*b\\*\nbody", { headPos: 9 });
    const collector = makeCollector();
    const handled = handleEscapeNode(nodeRef(2, 4, "Escape"), ctx, collector);
    expect(handled).toBe(true);
    expect(collector.hides).toEqual([{ from: 2, to: 3 }]);
  });

  it("leaves the backslash visible on the active line", () => {
    const { ctx } = makeContext("a \\*b", { headPos: 0 });
    const collector = makeCollector();
    handleEscapeNode(nodeRef(2, 4, "Escape"), ctx, collector);
    expect(collector.marks).toHaveLength(0);
  });

  it("hides the backslash in reading mode (activeLine null)", () => {
    const { ctx } = makeUnfocusedContext("a \\*b");
    const collector = makeCollector();
    handleEscapeNode(nodeRef(2, 4, "Escape"), ctx, collector);
    expect(collector.hides).toEqual([{ from: 2, to: 3 }]);
  });
});

describe("handleMarkHidingNode non-marker", () => {
  it("returns false and adds nothing for non-marker nodes", () => {
    const { ctx } = makeContext("plain");
    const collector = makeCollector();
    const handled = handleMarkHidingNode(
      nodeRef(0, 5, "Paragraph"),
      ctx,
      collector,
    );
    expect(handled).toBe(false);
    expect(collector.marks).toHaveLength(0);
  });
});
