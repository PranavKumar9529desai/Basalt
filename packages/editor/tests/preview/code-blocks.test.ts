/**
 * Tier 2 — preview handler tests for `src/preview/code-blocks.ts`
 * (`handleCodeBlockNode`, `CodeFlairWidget`).
 *
 * Behavior contract (from source; values pinned from real Lezer trees):
 *  - Typed Basalt blocks (`DqlQuery`) and FencedCode with a Basalt info tag
 *    (`dql`/`dataview`/`tasks`/`mermaid`): adds `cm-live-code`/`-begin`/`-end`
 *    line classes, returns `false` (defers widget dispatch to the block
 *    widget), and does NOT record a code-block range.
 *  - Other FencedCode / CodeBlock: records the block range into
 *    `ctx.codeBlockRanges`, adds begin/mid/end code-block line classes. Every
 *    line carries the base `cm-live-code`; the first line additionally gets
 *    `cm-live-code-begin`, the last `cm-live-code-end`, and a single-line block
 *    gets `cm-live-code-begin` + `cm-live-code-end`. Returns `true`.
 *  - With no cursor inside the block, the fence text on both fence lines is
 *    concealed with widget-less replaces (`collector.hides`) and one
 *    `CodeFlairWidget` is placed at the end of the opening line. The fence LINES
 *    stay, which is what keeps the block's height identical between caret
 *    states.
 *    `hasCursor` requires renderModeFacet === "live" AND the head inside
 *    [node.from..node.to]; in reading mode the chrome always renders.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  EditorState,
  EditorSelection,
  type Extension,
} from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  SearchQuery,
  openSearchPanel,
  search,
  setSearchQuery,
} from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { describe, expect, it } from "vitest";
import {
  CodeFlairWidget,
  handleCodeBlockNode,
} from "../../src/preview/code-blocks";
import { renderModeFacet } from "../../src/preview/render-mode";
import {
  basaltMarkdownExtensions,
  makeCollector,
  testMarkdownFixture,
} from "../_helpers";

function stateFor(
  doc: string,
  headPos: number,
  extra: Extension[] = [],
  selection?: { anchor: number; head: number },
) {
  return EditorState.create({
    doc,
    selection: selection
      ? EditorSelection.single(selection.anchor, selection.head)
      : EditorSelection.cursor(headPos),
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: basaltMarkdownExtensions,
      }),
      search(),
      ...extra,
    ],
  });
}

function codeNode(state: EditorState, name: string): SyntaxNode {
  const tree =
    ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state);
  let node: SyntaxNode | null = null;
  tree.iterate({
    enter(n) {
      if (n.name === name) {
        node = n.node;
        return false;
      }
    },
  });
  expect(node).not.toBeNull();
  return node!;
}

interface InvokeOptions {
  focused?: boolean;
  selection?: { anchor: number; head: number };
  /** Open the find panel with this query before running the handler. */
  search?: string;
}

/** Open the find panel (the highlighter paints only then) and set a query. */
function withSearch(state: EditorState, query: string): EditorState {
  const view = new EditorView({ state });
  openSearchPanel(view);
  view.dispatch({
    effects: setSearchQuery.of(new SearchQuery({ search: query })),
  });
  const next = view.state;
  view.destroy();
  return next;
}

function invoke(
  doc: string,
  headPos: number,
  nodeName: string,
  extra: Extension[] = [],
  opts: InvokeOptions = {},
) {
  let state = stateFor(doc, headPos, extra, opts.selection);
  if (opts.search !== undefined) state = withSearch(state, opts.search);
  const node = codeNode(state, nodeName);
  const ranges: { from: number; to: number }[] = [];
  const ctx = {
    activeLine: null as never,
    headPos,
    window: { from: 0, to: state.doc.length },
    state,
    hasFocus: opts.focused ?? true,
    codeBlockRanges: ranges,
  };
  const c = makeCollector();
  const handled = handleCodeBlockNode(
    {
      from: node.from,
      to: node.to,
      type: { name: nodeName } as never,
      node: node as never,
    } as never,
    0,
    state.doc.length,
    ctx,
    c,
  );
  return {
    handled,
    ranges,
    lines: c.lines,
    marks: c.marks,
    hides: c.hides,
    replaces: c.replaces,
    points: c.points,
  };
}

describe("handleCodeBlockNode — FencedCode (js)", () => {
  it("records the range, adds code lines, and returns true", () => {
    const doc = "```js\ncode\n```";
    const { handled, ranges, lines } = invoke(doc, 10, "FencedCode");
    expect(handled).toBe(true);
    expect(ranges).toEqual([{ from: 0, to: doc.length }]);
    expect(lines).toEqual([
      { pos: 0, className: "cm-live-code cm-live-code-begin" },
      { pos: 6, className: "cm-live-code" },
      { pos: 11, className: "cm-live-code cm-live-code-end" },
    ]);
  });

  it("adds no chrome when the cursor is inside (live mode)", () => {
    const doc = "```js\ncode\n```";
    const { hides, points } = invoke(doc, 5, "FencedCode");
    expect(hides).toHaveLength(0);
    expect(points).toHaveLength(0);
  });

  it("conceals both fence lines and floats one flair when the cursor is outside", () => {
    const doc = "before\n```js\ncode\n```\nafter";
    const { hides, points } = invoke(doc, doc.length - 1, "FencedCode");
    // opening fence line (7..12) and closing fence line (18..21)
    expect(hides).toEqual([
      { from: 7, to: 12 },
      { from: 18, to: 21 },
    ]);
    expect(points).toHaveLength(1);
    expect(points[0].pos).toBe(12);
    expect(points[0].widget).toBeInstanceOf(CodeFlairWidget);
  });

  it("keeps the fence concealed in a blurred pane", () => {
    const doc = "```js\ncode\n```";
    const { hides, points } = invoke(doc, 5, "FencedCode", [], {
      focused: false,
    });
    expect(hides).toHaveLength(2);
    expect(points).toHaveLength(1);
  });

  it("keeps the fence concealed during a non-empty drag selection (ADR-0142)", () => {
    const doc = "```js\ncode\n```";
    const { hides } = invoke(doc, 5, "FencedCode", [], {
      selection: { anchor: 0, head: doc.length },
    });
    expect(hides).toHaveLength(2);
  });

  it("reveals the fence when a find match overlaps the block", () => {
    const doc = "before\n```js\ncode\n```\nafter";
    // Caret outside the block: the fences are concealed...
    expect(invoke(doc, 0, "FencedCode").hides).toHaveLength(2);
    // ...unless an active find match sits inside it.
    const searched = invoke(doc, 0, "FencedCode", [], { search: "code" });
    expect(searched.hides).toHaveLength(0);
    expect(searched.points).toHaveLength(0);
  });

  it("shows the language name as the flair and the icon only for an untagged fence", () => {
    const tagged = new CodeFlairWidget("js", 0, 5, "").toDOM(undefined as never);
    expect(tagged.textContent).toBe("js");
    expect(tagged.querySelector(".cm-code-flair-icon")).toBeNull();

    const untagged = new CodeFlairWidget("", 0, 5, "").toDOM(
      undefined as never,
    );
    expect(untagged.textContent).toBe("");
    expect(untagged.querySelector(".cm-code-flair-icon")).not.toBeNull();
  });

  it("leaves the container prefix to its own owner inside a blockquote", () => {
    // `> ```js` — the QuoteMark conceals `> ` on the opening line and the code
    // chrome conceals it on the closing one, so the fence replaces start after
    // the prefix and two replace ranges never overlap.
    const doc = "> ```js\n> code\n> ```\nafter";
    const { hides } = invoke(doc, doc.length - 1, "FencedCode");
    // Body/closing prefixes own `> `; the fence replaces cover only the fence.
    expect([...hides].sort((a, b) => a.from - b.from)).toEqual([
      { from: 2, to: 7 },
      { from: 8, to: 10 },
      { from: 15, to: 17 },
      { from: 17, to: 20 },
    ]);
  });

  it("adds chrome in reading mode even with the cursor inside", () => {
    const doc = "```js\ncode\n```";
    const { hides, points } = invoke(doc, 5, "FencedCode", [
      renderModeFacet.of("reading"),
    ]);
    expect(hides).toHaveLength(2);
    expect(points).toHaveLength(1);
    expect(points[0].widget).toBeInstanceOf(CodeFlairWidget);
  });
});

describe("handleCodeBlockNode — DqlQuery (```dql)", () => {
  it("adds code lines, defers (returns false), and does NOT record a range", () => {
    const doc = "```dql\nTABLE FROM x\n```";
    const { handled, ranges, lines } = invoke(doc, 5, "DqlQuery");
    expect(handled).toBe(false);
    expect(ranges).toEqual([]);
    expect(lines).toEqual([
      { pos: 0, className: "cm-live-code cm-live-code-begin" },
      { pos: 7, className: "cm-live-code" },
      { pos: 20, className: "cm-live-code cm-live-code-end" },
    ]);
  });
});

describe("handleCodeBlockNode — indented CodeBlock", () => {
  it("records the range, adds code lines, returns true, no widgets", () => {
    const doc = "    indented";
    const { handled, ranges, lines, replaces } = invoke(doc, 0, "CodeBlock");
    expect(handled).toBe(true);
    expect(ranges).toEqual([{ from: 4, to: doc.length }]);
    expect(lines).toEqual([
      {
        pos: 0,
        className: "cm-live-code cm-live-code-begin cm-live-code-end",
      },
    ]);
    expect(replaces).toHaveLength(0);
  });
});

describe("handleCodeBlockNode — non-code node", () => {
  it("returns false for a Paragraph node", () => {
    const state = stateFor("plain", 0);
    const ranges: { from: number; to: number }[] = [];
    const ctx = {
      activeLine: null as never,
      hasFocus: true,
      headPos: 0,
      window: { from: 0, to: state.doc.length },
      state,
      codeBlockRanges: ranges,
    };
    const c = makeCollector();
    const handled = handleCodeBlockNode(
      { from: 0, to: 5, type: { name: "Paragraph" } as never } as never,
      0,
      5,
      ctx,
      c,
    );
    expect(handled).toBe(false);
    expect(ranges).toEqual([]);
    expect(c.lines).toHaveLength(0);
  });
});

describe("code-block box — constant height invariant", () => {
  const doc = "before\n```js\nconst x = 1\n```\nafter";

  /** The geometry-affecting line classes (begin/mid/end strips) for a fixture.
   * These are what drive the box's height; if they are identical whether the
   * caret is inside or outside the block, the block cannot grow/shrink on
   * reveal (the header/footer are absolute overlays that consume no height). */
  function codeLineClasses(
    selection: number,
  ): { pos: number; class: string }[] {
    const { report } = testMarkdownFixture(doc, { selection });
    return report.lineClasses
      .filter((l) => l.class.includes("cm-live-code"))
      .sort((a, b) => a.pos - b.pos);
  }

  it("produces identical code-line geometry classes inside vs outside the block", () => {
    // "before" is outside; a position inside the code (e.g. 12) is inside.
    const outside = codeLineClasses(0);
    const inside = codeLineClasses(12);
    expect(inside).toEqual(outside);
    expect(inside).toContainEqual({
      pos: 7,
      class: "cm-live-code cm-live-code-begin",
    });
    expect(inside).toContainEqual({ pos: 13, class: "cm-live-code" });
    expect(inside).toContainEqual({
      pos: 25,
      class: "cm-live-code cm-live-code-end",
    });
  });

  it("does not change the number of code-block lines between caret states", () => {
    expect(codeLineClasses(0)).toHaveLength(3);
    expect(codeLineClasses(12)).toHaveLength(3);
  });

  it("floats the flair only when the caret is outside (live)", () => {
    const outside = testMarkdownFixture(doc, { selection: 0 });
    const inside = testMarkdownFixture(doc, { selection: 12 });
    expect(
      outside.report.replaces.filter((r) => r.widget === "CodeFlairWidget"),
    ).toHaveLength(1);
    expect(
      inside.report.replaces.some((r) => r.widget === "CodeFlairWidget"),
    ).toBe(false);
  });

  it("forces the flair in reading mode even with the caret inside the block", () => {
    const reading = testMarkdownFixture(doc, {
      renderMode: "reading",
      selection: 12,
    });
    expect(
      reading.report.replaces.some((r) => r.widget === "CodeFlairWidget"),
    ).toBe(true);
  });
});
