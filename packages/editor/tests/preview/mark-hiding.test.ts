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
import { EditorSelection, EditorState } from "@codemirror/state";
import {
  HIDE_MARKS,
  handleEscapeNode,
  handleMarkHidingNode,
} from "../../src/preview/mark-hiding";
import { handleHeading7Lines } from "../../src/preview/headings";
import { handleInlineMathNode } from "../../src/block-widgets/math-widget";
import { deriveRevealContext } from "../../src/preview/reveal-policy";
import type { DecorationContext } from "../../src/preview/types";
import { makeContext, makeUnfocusedContext } from "../_helpers/mock-context";
import { makeCollector, parseMarkdown } from "../_helpers";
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
    parent?: {
      from: number;
      to: number;
      name: string;
      type: { name: string };
      parent?: null;
    };
  } = { from, to, type: { name } };
  if (parent) {
    // Mirror a real SyntaxNode closely enough for parent walks: both the
    // `name` getter and `type.name` are present.
    nodeObj.parent = {
      from: parent.from,
      to: parent.to,
      name: parent.name,
      type: { name: parent.name },
      parent: null,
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
  const closer = () =>
    nodeRef(9, 11, "HighlightMark", { from: 0, to: 11, name: "Highlight" });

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

/** Every real syntax node of `name` in document order. The iterate callback
 *  receives a mutable cursor, so snapshot the stable `node` accessor. */
function markNodes(
  tree: ReturnType<typeof parseMarkdown>["tree"],
  name: string,
): SyntaxNodeRef[] {
  const out: SyntaxNodeRef[] = [];
  tree.iterate({
    enter(node) {
      if (node.name === name) {
        out.push({
          from: node.from,
          to: node.to,
          type: node.type,
          node: node.node,
        } as SyntaxNodeRef);
      }
    },
  });
  return out;
}

/** A real DecorationContext for a parsed state (mirrors the walk's shape).
 *  Moves the selection to `headPos` unless the caller already set one. */
function contextFor(
  state: EditorState,
  headPos: number,
  keepSelection = false,
): DecorationContext {
  const effective = keepSelection
    ? state
    : state.update({ selection: EditorSelection.cursor(headPos) }).state;
  return {
    window: { from: 0, to: effective.doc.length },
    headPos,
    state: effective,
    hasFocus: true,
    codeBlockRanges: [],
  };
}

describe("handleMarkHidingNode nested inline spans", () => {
  const revealAll = (marks: SyntaxNodeRef[], ctx: DecorationContext) => {
    for (const mark of marks) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.hides).toEqual([]);
      expect(collector.marks).toHaveLength(1);
    }
  };

  it("reveals every delimiter of ***bold italic*** from the inner span", () => {
    const { tree, state } = parseMarkdown("***bold italic***");
    const marks = markNodes(tree, "EmphasisMark");
    expect(marks.length).toBeGreaterThan(1);
    // Caret inside the italic text: the outer bold delimiters reveal too.
    revealAll(marks, contextFor(state, 6));
  });

  it("reveals every delimiter of ***bold italic*** from the outer boundary", () => {
    const { tree, state } = parseMarkdown("***bold italic***");
    revealAll(markNodes(tree, "EmphasisMark"), contextFor(state, 0));
  });

  it("reveals a bold delimiter when the caret is inside a nested wikilink", () => {
    const doc = "**bold [[link]]**";
    const { tree, state } = parseMarkdown(doc);
    const emphasis = markNodes(tree, "EmphasisMark");
    const wiki = markNodes(tree, "WikiLinkMark");
    expect(emphasis.length).toBeGreaterThan(0);
    expect(wiki).toHaveLength(2);
    const ctx = contextFor(state, doc.indexOf("link") + 1);
    revealAll([...emphasis, ...wiki], ctx);
  });
});

describe("handleMarkHidingNode empty wikilink", () => {
  it("keeps both bracket pairs of [[]] visible wherever the caret is", () => {
    const { tree, state } = parseMarkdown("see [[]] pls");
    const marks = markNodes(tree, "WikiLinkMark");
    expect(marks).toHaveLength(2);
    for (const headPos of [0, 5, state.doc.length]) {
      for (const mark of marks) {
        const collector = makeCollector();
        handleMarkHidingNode(mark, contextFor(state, headPos), collector);
        expect(collector.hides).toEqual([]);
        expect(collector.marks).toEqual([]);
      }
    }
  });
});

describe("handleMarkHidingNode multi-cursor", () => {
  it("reveals spans touched by any cursor, not just the primary one", () => {
    const doc = "**bold** and *em*";
    const { tree, state: base } = parseMarkdown(doc, {
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const state = base.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(3), // inside **bold**
        EditorSelection.cursor(doc.indexOf("em")), // inside *em*
      ]),
    }).state;
    const ctx = contextFor(state, 3, true);
    for (const mark of markNodes(tree, "EmphasisMark")) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.hides).toEqual([]);
      expect(collector.marks).toHaveLength(1);
    }
  });

  it("conceals when no cursor touches the span", () => {
    const doc = "**bold** and *em*";
    const { tree, state: base } = parseMarkdown(doc, {
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const state = base.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(9),
        EditorSelection.cursor(12),
      ]),
    }).state;
    const ctx = contextFor(state, 9, true);
    for (const mark of markNodes(tree, "EmphasisMark")) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.marks).toEqual([]);
      expect(collector.hides).toHaveLength(1);
    }
  });
});

describe("handleMarkHidingNode carried RevealContext", () => {
  it("uses ctx.reveal instead of deriving from the state", () => {
    const { ctx, state } = makeContext("==a== b", { headPos: 6 });
    const reveal = {
      ...deriveRevealContext(state, { hasFocus: true }),
      // An active search hit over the highlight reveals it even though the
      // caret sits outside the span.
      searchHighlightRanges: [{ from: 0, to: 5 }],
    };
    const collector = makeCollector();
    handleMarkHidingNode(
      nodeRef(3, 5, "HighlightMark", { from: 0, to: 5, name: "Highlight" }),
      { ...ctx, reveal } as DecorationContext,
      collector,
    );
    expect(collector.hides).toEqual([]);
    expect(collector.marks).toEqual([
      { from: 3, to: 5, className: "cm-live-inline-mark" },
    ]);
  });
});

describe("handleMarkHidingNode selection modes", () => {
  it("keeps a wikilink's brackets concealed during a non-empty selection (ADR-0142)", () => {
    const doc = "see [[target|alias]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false });
    const marks = markNodes(tree, "WikiLinkMark");
    expect(marks.length).toBeGreaterThan(0);
    const dragged = state.update({
      selection: EditorSelection.range(0, doc.length),
    }).state;
    const ctx = contextFor(dragged, 0, true);
    for (const mark of marks) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.marks).toHaveLength(0);
      expect(collector.hides).toHaveLength(1);
    }
  });

  it("keeps inline math's $ marks concealed during a non-empty selection", () => {
    const doc = "text $x$ more";
    const { tree, state } = parseMarkdown(doc);
    const marks = markNodes(tree, "InlineMathMark");
    expect(marks).toHaveLength(2);
    const dragged = state.update({
      selection: EditorSelection.range(0, doc.length),
    }).state;
    const ctx = contextFor(dragged, 0, true);
    for (const mark of marks) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.marks).toHaveLength(0);
      expect(collector.hides).toHaveLength(1);
    }
  });
});

describe("handleHeading7Lines", () => {
  const doc = "####### title\nbody";

  it("reveals the marker while the caret is on its line", () => {
    const { ctx } = makeContext(doc, { headPos: 0 });
    const collector = makeCollector();
    handleHeading7Lines(0, doc.length, ctx, collector);
    expect(collector.lines).toEqual([
      { pos: 0, className: "cm-live-heading-7" },
    ]);
    expect(collector.hides).toEqual([]);
  });

  it("hides the marker when the caret is on another line", () => {
    const { ctx } = makeContext(doc, { headPos: doc.length - 1 });
    const collector = makeCollector();
    handleHeading7Lines(0, doc.length, ctx, collector);
    expect(collector.lines).toEqual([
      { pos: 0, className: "cm-live-heading-7" },
    ]);
    expect(collector.hides).toEqual([{ from: 0, to: 8 }]);
  });

  it("hides the marker in reading mode", () => {
    const { ctx } = makeUnfocusedContext(doc);
    const collector = makeCollector();
    handleHeading7Lines(0, doc.length, ctx, collector);
    expect(collector.hides).toEqual([{ from: 0, to: 8 }]);
  });
});

describe("inline math widget and $ marks share one reveal decision", () => {
  const doc = "text $x$ more";

  function mathNodes() {
    const { tree, state } = parseMarkdown(doc);
    const math = markNodes(tree, "InlineMath")[0];
    const marks = markNodes(tree, "InlineMathMark");
    return { math, marks, state };
  }

  it("renders the widget and conceals both $ marks when the caret is elsewhere on the line", () => {
    const { math, marks, state } = mathNodes();
    expect(marks).toHaveLength(2);
    const ctx = contextFor(state, 0);

    const widgets = makeCollector();
    expect(handleInlineMathNode(math, ctx, widgets)).toBe(true);
    expect(widgets.replaces).toHaveLength(1);

    for (const mark of marks) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.marks).toEqual([]);
      expect(collector.hides).toHaveLength(1);
    }
  });

  it("keeps raw source with both $ marks visible when the caret is inside the math span", () => {
    const { math, marks, state } = mathNodes();
    const ctx = contextFor(state, doc.indexOf("$x$") + 1);

    const widgets = makeCollector();
    expect(handleInlineMathNode(math, ctx, widgets)).toBe(false);
    expect(widgets.replaces).toHaveLength(0);

    for (const mark of marks) {
      const collector = makeCollector();
      handleMarkHidingNode(mark, ctx, collector);
      expect(collector.hides).toEqual([]);
      expect(collector.marks).toHaveLength(1);
    }
  });
});
