/**
 * Tier 2 — preview handler tests for `src/preview/inline-marks.ts`
 * (`handleInlineNode`, `handleTagsInLine`).
 *
 * `handleInlineNode` dispatches on Lezer node names and adds mark decorations:
 *   InlineCode -> cm-live-inline-code (handled, no descend)
 *   WikiLink   -> cm-live-wikilink  (handled, no descend)
 *   Highlight  -> cm-live-highlight (handled, no descend)
 *   Strikethrough -> cm-live-strikethrough (handled, no descend)
 *   HTMLTag    -> cm-live-html-tag  (handled, no descend)
 *   StrongEmphasis -> cm-live-strong (returns false to descend)
 *   Emphasis   -> cm-live-em        (returns false to descend)
 *   anything else -> false, no marks
 */
import { describe, expect, it } from "vitest";
import {
  handleInlineNode,
  handleTagsInLine,
} from "../../src/preview/inline-marks";
import { EditorState } from "@codemirror/state";
import { linkTargetKindFacet } from "../../src/facets";
import { deriveRevealContext } from "../../src/preview/reveal-policy";
import { makeCollector } from "../_helpers";
import { parseMarkdown } from "../_helpers/parse-markdown";
import type { SyntaxNodeRef } from "@lezer/common";

/** Get the first descendant node of a given type from a parsed doc. */
function firstNode(
  type: ReturnType<typeof parseMarkdown>["tree"],
  name: string,
): SyntaxNodeRef | null {
  let result: { from: number; to: number; type: SyntaxNodeRef["type"] } | null =
    null;
  type.iterate({
    enter(node) {
      if (node.name === name) {
        result = { from: node.from, to: node.to, type: node.type };
        return false;
      }
    },
  });
  return result as SyntaxNodeRef | null;
}

/** Wrap a node into a minimal SyntaxNodeRef to pass to handleInlineNode. */
function nodeRef(from: number, to: number, name: string): SyntaxNodeRef {
  return { from, to, type: { name } as SyntaxNodeRef["type"] } as SyntaxNodeRef;
}

describe("handleInlineNode", () => {
  it("maps InlineCode -> cm-live-inline-code, does not descend", () => {
    const { tree } = parseMarkdown("text `code` more");
    const node = firstNode(tree, "InlineCode");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    const handled = handleInlineNode(
      nodeRef(node!.from, node!.to, "InlineCode"),
      collector,
    );
    expect(handled).toBe(true);
    expect(collector.marks).toEqual([
      { from: node!.from, to: node!.to, className: "cm-live-inline-code" },
    ]);
  });

  it("conceals the target and pipe of an aliased wikilink", () => {
    // `[[target|alias]]` shows only the alias until the cursor enters.
    const doc = "see [[note|Alias]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    const pipePos = doc.indexOf("|");
    expect(collector.hides).toContainEqual({
      from: node!.from + 2,
      to: pipePos + 1,
    });
  });

  it("keeps a wikilink fully visible while the cursor is inside it", () => {
    const doc = "see [[note|Alias]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false, selection: 6 });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    expect(collector.hides).toHaveLength(0);
  });

  it("keeps the alias concealed in a blurred pane (selection inside the link)", () => {
    // Focus gates the reveal: a background pane keeps the rendered alias even
    // though a collapsed selection sits inside the link.
    const doc = "see [[note|Alias]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false, selection: 6 });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
      false,
    );
    expect(collector.hides).toContainEqual({
      from: node!.from + 2,
      to: doc.indexOf("|") + 1,
    });
  });

  it("keeps the target concealed during a range selection (no line reflow)", () => {
    const doc = "see [[note|Alias]] pls";
    const { tree, state } = parseMarkdown(doc, {
      pipes: false,
      selection: { anchor: 5, head: 12 },
    });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    expect(collector.hides).not.toHaveLength(0);
  });

  it("reveals the target through a carried RevealContext search hit", () => {
    // The active find match overlaps the link, so the alias source shows even
    // though the caret sits outside it.
    const doc = "see [[note|Alias]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const reveal = {
      ...deriveRevealContext(state, { hasFocus: true }),
      searchHighlightRanges: [{ from: node!.from, to: node!.to }],
    };
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
      true,
      reveal,
    );
    expect(collector.hides).toHaveLength(0);
  });

  it("keeps the source visible for an empty alias", () => {
    const doc = "see [[note|]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    const hidden = collector.hides;
    expect(hidden).toHaveLength(0);
  });

  it("does not conceal anything for an alias without a target", () => {
    const doc = "see [[|Alias]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    const hidden = collector.hides;
    expect(hidden).toHaveLength(0);
  });

  it("conceals only up to the first pipe", () => {
    const doc = "see [[note|a|b]] pls";
    const { tree, state } = parseMarkdown(doc, { pipes: false });
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    const hidden = collector.hides;
    expect(hidden).toHaveLength(1);
    expect(hidden[0].to).toBe(doc.indexOf("|") + 1);
  });

  it("maps WikiLink -> cm-live-wikilink", () => {
    const { tree } = parseMarkdown("see [[note]] pls");
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(nodeRef(node!.from, node!.to, "WikiLink"), collector);
    expect(collector.marks).toEqual([
      { from: node!.from, to: node!.to, className: "cm-live-wikilink" },
    ]);
  });

  it("marks a folder wikilink distinctly and tags its resolved kind", () => {
    const doc = "see [[docs/]] pls";
    const { tree } = parseMarkdown(doc);
    const node = firstNode(tree, "WikiLink");
    expect(node).not.toBeNull();
    const state = EditorState.create({
      doc,
      extensions: [
        linkTargetKindFacet.of((target) =>
          target === "docs/" ? "folder" : "note",
        ),
      ],
    });
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    expect(collector.marks).toEqual([
      {
        from: node!.from,
        to: node!.to,
        className: "cm-live-wikilink cm-live-wikilink-folder",
        attributes: { "data-link-target": "docs/", "data-link-type": "folder" },
      },
    ]);
  });

  it("keeps plain note styling for a note wikilink", () => {
    const doc = "see [[note]] pls";
    const { tree } = parseMarkdown(doc);
    const node = firstNode(tree, "WikiLink");
    const state = EditorState.create({
      doc,
      extensions: [linkTargetKindFacet.of(() => "note")],
    });
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "WikiLink"),
      collector,
      state,
    );
    expect(collector.marks).toEqual([
      {
        from: node!.from,
        to: node!.to,
        className: "cm-live-wikilink",
        attributes: { "data-link-target": "note", "data-link-type": "note" },
      },
    ]);
  });

  it("maps Highlight -> cm-live-highlight", () => {
    const { tree } = parseMarkdown("==hl==");
    const node = firstNode(tree, "Highlight");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(nodeRef(node!.from, node!.to, "Highlight"), collector);
    expect(collector.marks).toEqual([
      { from: node!.from, to: node!.to, className: "cm-live-highlight" },
    ]);
  });

  it("adds the color class from the emoji at the opening delimiter", () => {
    const { tree, state } = parseMarkdown("==🟡hl==");
    const node = firstNode(tree, "Highlight");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "Highlight"),
      collector,
      state,
    );
    expect(collector.marks).toEqual([
      {
        from: node!.from,
        to: node!.to,
        className: "cm-live-highlight cm-live-highlight-yellow",
      },
    ]);
  });

  it("marks a highlight spanning soft line breaks as multiline", () => {
    const { tree, state } = parseMarkdown("==🟡a\nb==");
    const node = firstNode(tree, "Highlight");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "Highlight"),
      collector,
      state,
    );
    expect(collector.marks).toEqual([
      {
        from: node!.from,
        to: node!.to,
        className:
          "cm-live-highlight cm-live-highlight-yellow cm-live-highlight-multiline",
      },
    ]);
  });

  it("puts the band caps on the first and last visible lines", () => {
    // Closer alone on line 3: its line collapses into line 2, so line 2 carries
    // the closing cap.
    const { tree, state } = parseMarkdown("==🟡a\nb\n==");
    const node = firstNode(tree, "Highlight");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "Highlight"),
      collector,
      state,
    );
    expect(collector.lines).toEqual([
      { pos: 0, className: "cm-live-highlight-start" },
      { pos: 6, className: "cm-live-highlight-end" },
    ]);
  });

  it("caps the closer's own line when the closer shares it with text", () => {
    const { tree, state } = parseMarkdown("==🟡a\nb==");
    const node = firstNode(tree, "Highlight");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "Highlight"),
      collector,
      state,
    );
    expect(collector.lines).toEqual([
      { pos: 0, className: "cm-live-highlight-start" },
      { pos: 6, className: "cm-live-highlight-end" },
    ]);
  });

  it("adds no band caps to a single-line highlight", () => {
    const { tree, state } = parseMarkdown("==🟡hl==");
    const node = firstNode(tree, "Highlight");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(
      nodeRef(node!.from, node!.to, "Highlight"),
      collector,
      state,
    );
    expect(collector.lines).toEqual([]);
  });

  it("maps Strikethrough -> cm-live-strikethrough", () => {
    const { tree } = parseMarkdown("~~gone~~");
    const node = firstNode(tree, "Strikethrough");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    handleInlineNode(nodeRef(node!.from, node!.to, "Strikethrough"), collector);
    expect(collector.marks).toEqual([
      { from: node!.from, to: node!.to, className: "cm-live-strikethrough" },
    ]);
  });

  it("maps StrongEmphasis -> cm-live-strong and descends", () => {
    const { tree } = parseMarkdown("**bold**");
    const node = firstNode(tree, "StrongEmphasis");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    const handled = handleInlineNode(
      nodeRef(node!.from, node!.to, "StrongEmphasis"),
      collector,
    );
    expect(handled).toBe(false);
    expect(collector.marks).toEqual([
      { from: node!.from, to: node!.to, className: "cm-live-strong" },
    ]);
  });

  it("maps Emphasis -> cm-live-em and descends", () => {
    const { tree } = parseMarkdown("*em*");
    const node = firstNode(tree, "Emphasis");
    expect(node).not.toBeNull();
    const collector = makeCollector();
    const handled = handleInlineNode(
      nodeRef(node!.from, node!.to, "Emphasis"),
      collector,
    );
    expect(handled).toBe(false);
    expect(collector.marks).toEqual([
      { from: node!.from, to: node!.to, className: "cm-live-em" },
    ]);
  });

  it("maps HTMLTag -> cm-live-html-tag", () => {
    const collector = makeCollector();
    const handled = handleInlineNode(nodeRef(0, 5, "HTMLTag"), collector);
    expect(handled).toBe(true);
    expect(collector.marks).toEqual([
      { from: 0, to: 5, className: "cm-live-html-tag" },
    ]);
  });

  it("returns false and adds no marks for an unrelated node name", () => {
    const collector = makeCollector();
    const handled = handleInlineNode(nodeRef(0, 3, "Paragraph"), collector);
    expect(handled).toBe(false);
    expect(collector.marks).toHaveLength(0);
  });
});

describe("handleTagsInLine", () => {
  it("marks a valid #tag with cm-live-tag at correct offsets", () => {
    const collector = makeCollector();
    handleTagsInLine(0, "#hello world", [], collector);
    expect(collector.marks).toEqual([
      {
        from: 0,
        to: 6,
        className: "cm-live-tag",
        attributes: { "data-tag-key": "hello" },
      },
    ]);
  });

  it("skips tags whose span falls inside a code-block range", () => {
    const collector = makeCollector();
    // Whole line lives inside a fenced code block -> no tags marked.
    handleTagsInLine(0, "#code here", [{ from: 0, to: 14 }], collector);
    expect(collector.marks).toHaveLength(0);
  });

  it("skips tags not preceded by whitespace or start-of-line", () => {
    const collector = makeCollector();
    handleTagsInLine(0, "foo#bar", [], collector);
    expect(collector.marks).toHaveLength(0);
  });

  it("marks multiple valid tags with correct absolute offsets", () => {
    const collector = makeCollector();
    handleTagsInLine(100, "#a #b #c", [], collector);
    expect(collector.marks).toEqual([
      {
        from: 100,
        to: 102,
        className: "cm-live-tag",
        attributes: { "data-tag-key": "a" },
      },
      {
        from: 103,
        to: 105,
        className: "cm-live-tag",
        attributes: { "data-tag-key": "b" },
      },
      {
        from: 106,
        to: 108,
        className: "cm-live-tag",
        attributes: { "data-tag-key": "c" },
      },
    ]);
  });

  it("line with no tags produces no marks", () => {
    const collector = makeCollector();
    handleTagsInLine(0, "just text", [], collector);
    expect(collector.marks).toHaveLength(0);
  });
});
