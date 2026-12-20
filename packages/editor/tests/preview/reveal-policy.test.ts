import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, Text } from "@codemirror/state";
import { forceParsing, syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  deriveRevealContext,
  isEmptyFenceBlock,
  isEmptyWikilink,
  isMarkerOnlyLine,
  isRevealed,
  isTreeCompleteFor,
  type RevealContext,
  type RevealRule,
} from "../../src/preview/reveal-policy";
import { renderModeFacet } from "../../src/preview/render-mode";
import {
  pointerHoldField,
  setPointerHold,
} from "../../src/preview/pointer-hold";
import {
  compositionField,
  setComposing,
} from "../../src/preview/composition";
import { calloutRawField, setCalloutRaw } from "../../src/preview/callout-raw";
import {
  setTableRawMode,
  tableRawModeField,
} from "../../src/block-widgets/table-state";
import { basaltMarkdownExtensions } from "../_helpers";

const CARET_OR_RANGE_SPAN: RevealRule = {
  granularity: "span",
  selectionMode: "caret-or-range",
};
const CARET_OR_RANGE_LINE: RevealRule = {
  granularity: "line",
  selectionMode: "caret-or-range",
};
const CARET_ONLY_SPAN: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
};
const CARET_ONLY_LINE: RevealRule = {
  granularity: "line",
  selectionMode: "caret-only",
};
const CARET_ONLY_BLOCK: RevealRule = {
  granularity: "block",
  selectionMode: "caret-only",
};
const INSIDE_CARET_SPAN: RevealRule = {
  granularity: "span",
  selectionMode: "inside-caret",
};
const SEARCH_ONLY_SPAN: RevealRule = {
  granularity: "span",
  selectionMode: "search-only",
};

function cursor(pos: number) {
  return { from: pos, to: pos, empty: true };
}

function range(from: number, to: number) {
  return { from, to, empty: from === to };
}

function makeContext(overrides: Partial<RevealContext> = {}): RevealContext {
  return {
    hasFocus: true,
    selectionRanges: [],
    searchHighlightRanges: [],
    pointerHold: false,
    composing: false,
    renderMode: "live",
    calloutRawRanges: [],
    tableRawRange: null,
    doc: Text.of(["hello world"]),
    ...overrides,
  };
}

describe("deriveRevealContext", () => {
  it("derives defaults from a bare editor state", () => {
    const state = EditorState.create({ doc: "hello world" });
    const ctx = deriveRevealContext(state, { hasFocus: true });

    expect(ctx.hasFocus).toBe(true);
    expect(ctx.selectionRanges).toEqual([cursor(0)]);
    expect(ctx.searchHighlightRanges).toEqual([]);
    expect(ctx.pointerHold).toBe(false);
    expect(ctx.composing).toBe(false);
    expect(ctx.renderMode).toBe("live");
    expect(ctx.calloutRawRanges).toEqual([]);
    expect(ctx.tableRawRange).toBeNull();
    expect(ctx.doc).toBe(state.doc);
  });

  it("preserves every selection range including multi-cursor and non-empty", () => {
    const state = EditorState.create({
      doc: "alpha beta gamma delta",
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(2),
          EditorSelection.range(6, 10),
          EditorSelection.cursor(17),
        ],
        0,
      ),
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const ctx = deriveRevealContext(state, { hasFocus: false });

    expect(ctx.hasFocus).toBe(false);
    expect(ctx.selectionRanges).toEqual([
      cursor(2),
      { from: 6, to: 10, empty: false },
      cursor(17),
    ]);
  });

  it("forwards active search highlight ranges", () => {
    const state = EditorState.create({ doc: "needle haystack needle" });
    const ranges = [
      { from: 0, to: 6 },
      { from: 17, to: 23 },
    ];
    const ctx = deriveRevealContext(state, {
      hasFocus: true,
      searchHighlightRanges: ranges,
    });

    expect(ctx.searchHighlightRanges).toEqual(ranges);
  });

  it("reads pointerHold, composing, callout raw, and table raw fields", () => {
    const live = EditorState.create({
      doc: "> [!note]\n> body\n",
      extensions: [
        pointerHoldField,
        compositionField,
        calloutRawField,
        tableRawModeField,
      ],
    });
    const state = live
      .update({
        effects: [
          setPointerHold.of(true),
          setComposing.of(true),
          setCalloutRaw.of({ from: 0, to: 14 }),
          setTableRawMode.of({ from: 2, to: 8 }),
        ],
      })
      .state;
    const ctx = deriveRevealContext(state, { hasFocus: true });

    expect(ctx.pointerHold).toBe(true);
    expect(ctx.composing).toBe(true);
    expect(ctx.calloutRawRanges).toEqual([{ from: 0, to: 14 }]);
    expect(ctx.tableRawRange).toEqual({ from: 2, to: 8 });
    expect(ctx.renderMode).toBe("live");
  });

  it("reads the render mode facet", () => {
    const state = EditorState.create({
      doc: "hello",
      extensions: [renderModeFacet.of("reading")],
    });
    expect(
      deriveRevealContext(state, { hasFocus: true }).renderMode,
    ).toBe("reading");
  });
});

describe("isRevealed — baseline and suppression", () => {
  it("never reveals in reading mode regardless of focus, selection, search, or raw overrides", () => {
    const span = { from: 0, to: 5 };
    const ctx = makeContext({
      renderMode: "reading",
      hasFocus: true,
      selectionRanges: [cursor(2)],
      searchHighlightRanges: [{ from: 0, to: 5 }],
      calloutRawRanges: [{ from: 0, to: 5 }],
      tableRawRange: { from: 0, to: 5 },
    });

    for (const granularity of ["line", "span", "block"] as const) {
      for (const selectionMode of [
        "caret-or-range",
        "caret-only",
        "inside-caret",
        "search-only",
      ] as const) {
        for (const allowRawOverride of [undefined, "callout", "table"] as const) {
          expect(
            isRevealed(ctx, span, {
              granularity,
              selectionMode,
              allowRawOverride,
            }),
          ).toBe(false);
        }
      }
    }
  });

  it("conceals when blurred, even with overlapping selection and raw overrides", () => {
    const span = { from: 0, to: 5 };
    const ctx = makeContext({
      hasFocus: false,
      selectionRanges: [cursor(2), range(1, 4)],
      calloutRawRanges: [{ from: 0, to: 5 }],
      tableRawRange: { from: 0, to: 5 },
    });

    expect(isRevealed(ctx, span, CARET_OR_RANGE_SPAN)).toBe(false);
    expect(isRevealed(ctx, span, CARET_ONLY_SPAN)).toBe(false);
    expect(isRevealed(ctx, span, INSIDE_CARET_SPAN)).toBe(false);
    expect(
      isRevealed(ctx, span, {
        granularity: "block",
        selectionMode: "caret-only",
        allowRawOverride: "callout",
      }),
    ).toBe(false);
    expect(
      isRevealed(ctx, span, {
        granularity: "block",
        selectionMode: "caret-only",
        allowRawOverride: "table",
      }),
    ).toBe(false);
    expect(isRevealed(ctx, span, CARET_OR_RANGE_LINE)).toBe(false);
  });

  it("reveals active search matches even when blurred or pointer-held", () => {
    const span = { from: 4, to: 8 };
    const searchHighlightRanges = [{ from: 8, to: 12 }];

    for (const hasFocus of [true, false]) {
      for (const pointerHold of [false, true]) {
        for (const composing of [false, true]) {
          const ctx = makeContext({
            hasFocus,
            pointerHold,
            composing,
            selectionRanges: [],
            searchHighlightRanges,
          });
          expect(isRevealed(ctx, span, SEARCH_ONLY_SPAN)).toBe(true);
          expect(isRevealed(ctx, span, CARET_ONLY_SPAN)).toBe(true);
          expect(isRevealed(ctx, span, CARET_ONLY_LINE)).toBe(true);
        }
      }
    }
  });

  it("uses inclusive overlap boundaries for search highlights", () => {
    const ctx = makeContext({
      hasFocus: false,
      searchHighlightRanges: [{ from: 5, to: 10 }],
    });
    const rule: RevealRule = {
      granularity: "span",
      selectionMode: "search-only",
    };

    // Touching either boundary counts as overlap.
    expect(isRevealed(ctx, { from: 0, to: 5 }, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 10, to: 15 }, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 4, to: 6 }, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 0, to: 4 }, rule)).toBe(false);
    expect(isRevealed(ctx, { from: 11, to: 15 }, rule)).toBe(false);
  });

  it("suppresses selection-driven reveals during pointerHold and composition", () => {
    const span = { from: 2, to: 6 };
    const selectionRanges = [cursor(4)];

    for (const guard of ["pointerHold", "composing"] as const) {
      const ctx = makeContext({
        selectionRanges,
        [guard]: true,
      } as Partial<RevealContext>);
      expect(isRevealed(ctx, span, CARET_OR_RANGE_SPAN)).toBe(false);
      expect(isRevealed(ctx, span, CARET_ONLY_SPAN)).toBe(false);
      expect(isRevealed(ctx, span, INSIDE_CARET_SPAN)).toBe(false);
      expect(isRevealed(ctx, span, CARET_ONLY_LINE)).toBe(false);
      expect(isRevealed(ctx, span, CARET_ONLY_BLOCK)).toBe(false);
    }

    const unguarded = makeContext({ selectionRanges });
    expect(isRevealed(unguarded, span, CARET_OR_RANGE_SPAN)).toBe(true);
  });
});

describe("isRevealed — line granularity", () => {
  const doc = Text.of(["# Heading", "second line", "third line"]);

  it("reveals when a caret or range touches the span's line", () => {
    const span = { from: 2, to: 5 };
    const caretCtx = makeContext({ doc, selectionRanges: [cursor(8)] });
    expect(isRevealed(caretCtx, span, CARET_OR_RANGE_LINE)).toBe(true);
    expect(isRevealed(caretCtx, span, CARET_ONLY_LINE)).toBe(true);

    // Caret at the start/end boundary of the line still touches it.
    expect(
      isRevealed(
        makeContext({ doc, selectionRanges: [cursor(0)] }),
        span,
        CARET_ONLY_LINE,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ doc, selectionRanges: [cursor(9)] }),
        span,
        CARET_ONLY_LINE,
      ),
    ).toBe(true);
  });

  it("conceals when the selection sits on another line", () => {
    const span = { from: 2, to: 5 };
    const ctx = makeContext({ doc, selectionRanges: [cursor(16)] });
    expect(isRevealed(ctx, span, CARET_OR_RANGE_LINE)).toBe(false);
    expect(isRevealed(ctx, span, CARET_ONLY_LINE)).toBe(false);
  });

  it("expands the span to full line bounds before testing selection", () => {
    const span = { from: 2, to: 3 };
    const ctx = makeContext({ doc, selectionRanges: [cursor(9)] });
    expect(isRevealed(ctx, span, CARET_ONLY_LINE)).toBe(true);
  });

  it("keeps a non-empty range selection from revealing on caret-only lines", () => {
    const span = { from: 2, to: 5 };
    const ctx = makeContext({
      doc,
      selectionRanges: [range(0, 4)],
    });
    expect(isRevealed(ctx, span, CARET_ONLY_LINE)).toBe(false);
    expect(isRevealed(ctx, span, CARET_OR_RANGE_LINE)).toBe(true);
  });

  it("handles multi-cursor selections across lines", () => {
    const span = { from: 2, to: 5 };
    const ctx = makeContext({
      doc,
      selectionRanges: [cursor(16), cursor(4)],
    });
    expect(isRevealed(ctx, span, CARET_ONLY_LINE)).toBe(true);

    const away = makeContext({
      doc,
      selectionRanges: [cursor(16), cursor(25)],
    });
    expect(isRevealed(away, span, CARET_ONLY_LINE)).toBe(false);
  });
});

describe("isRevealed — span and block granularity", () => {
  const span = { from: 5, to: 10 };

  it("caret-or-range reveals on collapsed or non-empty inclusive overlap", () => {
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(5)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(10)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(7)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(0, 5)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(10, 15)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(4)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(11)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(0, 4)] }),
        span,
        CARET_OR_RANGE_SPAN,
      ),
    ).toBe(false);
  });

  it("caret-only reveals collapsed carets inclusively but stays rendered for ranges (ADR-0142)", () => {
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(5)] }),
        span,
        CARET_ONLY_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(10)] }),
        span,
        CARET_ONLY_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(4)] }),
        span,
        CARET_ONLY_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(5, 10)] }),
        span,
        CARET_ONLY_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(0, 20)] }),
        span,
        CARET_ONLY_SPAN,
      ),
    ).toBe(false);
    // A non-empty range anywhere disables caret-only reveal, even with a caret.
    expect(
      isRevealed(
        makeContext({
          selectionRanges: [cursor(7), range(20, 24)],
        }),
        span,
        CARET_ONLY_SPAN,
      ),
    ).toBe(false);
  });

  it("inside-caret requires a collapsed caret strictly inside the span", () => {
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(6)] }),
        span,
        INSIDE_CARET_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(9)] }),
        span,
        INSIDE_CARET_SPAN,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(5)] }),
        span,
        INSIDE_CARET_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(10)] }),
        span,
        INSIDE_CARET_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(6, 7)] }),
        span,
        INSIDE_CARET_SPAN,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({
          selectionRanges: [cursor(7), range(20, 24)],
        }),
        span,
        INSIDE_CARET_SPAN,
      ),
    ).toBe(false);
  });

  it("search-only ignores selection entirely unless search highlights overlap", () => {
    const ctx = makeContext({
      selectionRanges: [cursor(7), range(0, 20)],
      searchHighlightRanges: [],
    });
    expect(isRevealed(ctx, span, SEARCH_ONLY_SPAN)).toBe(false);

    const searched = makeContext({
      selectionRanges: [cursor(7)],
      searchHighlightRanges: [{ from: 0, to: 1 }],
    });
    expect(isRevealed(searched, { from: 0, to: 1 }, SEARCH_ONLY_SPAN)).toBe(
      true,
    );
  });

  it("applies the same selection semantics at block granularity", () => {
    const block = { from: 0, to: 100 };
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(50)] }),
        block,
        CARET_ONLY_BLOCK,
      ),
    ).toBe(true);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [range(10, 20)] }),
        block,
        CARET_ONLY_BLOCK,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        makeContext({ selectionRanges: [cursor(0)] }),
        block,
        {
          granularity: "block",
          selectionMode: "caret-or-range",
        },
      ),
    ).toBe(true);
  });

  it("supports multi-cursor reveal across span and block rules", () => {
    const multi = makeContext({
      selectionRanges: [cursor(1), cursor(7), cursor(30)],
    });
    expect(isRevealed(multi, span, CARET_ONLY_SPAN)).toBe(true);
    expect(isRevealed(multi, span, CARET_OR_RANGE_SPAN)).toBe(true);

    const outside = makeContext({
      selectionRanges: [cursor(1), cursor(30)],
    });
    expect(isRevealed(outside, span, CARET_ONLY_SPAN)).toBe(false);
  });
});

describe("isRevealed — raw callout and table overrides", () => {
  const span = { from: 2, to: 6 };

  it("reveals callout raw ranges while focused and not pointer-held", () => {
    const ctx = makeContext({
      calloutRawRanges: [{ from: 4, to: 20 }],
    });
    const rule: RevealRule = {
      granularity: "block",
      selectionMode: "caret-only",
      allowRawOverride: "callout",
    };
    expect(isRevealed(ctx, span, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 20, to: 25 }, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 0, to: 1 }, rule)).toBe(false);
    expect(isRevealed(ctx, span, CARET_ONLY_BLOCK)).toBe(false);
    expect(
      isRevealed(
        { ...ctx, pointerHold: true },
        span,
        rule,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        { ...ctx, hasFocus: false },
        span,
        rule,
      ),
    ).toBe(false);
    expect(
      isRevealed(
        { ...ctx, renderMode: "reading" },
        span,
        rule,
      ),
    ).toBe(false);
  });

  it("reveals table raw range while focused and not pointer-held", () => {
    const ctx = makeContext({
      tableRawRange: { from: 0, to: 10 },
    });
    const rule: RevealRule = {
      granularity: "block",
      selectionMode: "caret-only",
      allowRawOverride: "table",
    };
    expect(isRevealed(ctx, span, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 9, to: 12 }, rule)).toBe(true);
    expect(isRevealed(ctx, { from: 11, to: 15 }, rule)).toBe(false);
    expect(
      isRevealed({ ...ctx, tableRawRange: null }, span, rule),
    ).toBe(false);
    expect(isRevealed(ctx, span, CARET_ONLY_BLOCK)).toBe(false);
    expect(isRevealed({ ...ctx, pointerHold: true }, span, rule)).toBe(false);
    expect(isRevealed({ ...ctx, hasFocus: false }, span, rule)).toBe(false);
  });

  it("does not cross-apply callout and table overrides", () => {
    const calloutCtx = makeContext({
      calloutRawRanges: [{ from: 0, to: 10 }],
    });
    const tableCtx = makeContext({
      tableRawRange: { from: 0, to: 10 },
    });
    const tableRule: RevealRule = {
      granularity: "block",
      selectionMode: "caret-only",
      allowRawOverride: "table",
    };
    const calloutRule: RevealRule = {
      granularity: "block",
      selectionMode: "caret-only",
      allowRawOverride: "callout",
    };

    expect(isRevealed(calloutCtx, span, tableRule)).toBe(false);
    expect(isRevealed(tableCtx, span, calloutRule)).toBe(false);
  });
});

describe("empty and marker-only construct helpers", () => {
  it("identifies marker-only heading/marker lines", () => {
    expect(isMarkerOnlyLine(Text.of(["#"]), 0, 1)).toBe(true);
    expect(isMarkerOnlyLine(Text.of(["### "]), 0, 4)).toBe(true);
    expect(isMarkerOnlyLine(Text.of(["   ##   "]), 0, 8)).toBe(true);
    expect(isMarkerOnlyLine(Text.of(["# Heading"]), 0, 1)).toBe(false);
    expect(isMarkerOnlyLine(Text.of(["plain text"]), 0, 10)).toBe(false);
    expect(isMarkerOnlyLine(Text.of([""]), 0, 0)).toBe(false);
    expect(isMarkerOnlyLine(Text.of(["> ", "- ", "1. "]), 0, 2)).toBe(true);
    expect(isMarkerOnlyLine(Text.of(["# a", "## "]), 0, 5)).toBe(false);
  });

  it("rejects invalid spans for marker-only lines", () => {
    const doc = Text.of(["#", "##"]);
    expect(isMarkerOnlyLine(doc, -1, 1)).toBe(false);
    expect(isMarkerOnlyLine(doc, 0, doc.length + 1)).toBe(false);
    expect(isMarkerOnlyLine(doc, 2, 1)).toBe(false);
  });

  it("identifies empty wikilinks", () => {
    const check = (s: string) => isEmptyWikilink(Text.of([s]), 0, s.length);
    expect(check("[[]]")).toBe(true);
    expect(check("[[ ]]")).toBe(true);
    expect(check("[[Target]]")).toBe(false);
    expect(check("[[Target|Alias]]")).toBe(false);
    expect(check("[[]")).toBe(false);
    expect(check("[]]")).toBe(false);
    expect(isEmptyWikilink(Text.of(["[[]]"]), 0, 2)).toBe(false);
    expect(isEmptyWikilink(Text.of(["[[]]"]), 0, 4)).toBe(true);
    expect(isEmptyWikilink(Text.of(["[[]"]), 0, 3)).toBe(false);
    expect(isEmptyWikilink(Text.of(["[[]]"]), -1, 4)).toBe(false);
  });

  it("identifies empty fenced code blocks", () => {
    const check = (s: string) => isEmptyFenceBlock(Text.of(s.split("\n")), 0, s.length);

    expect(check("```\n```")).toBe(true);
    expect(check("```js\n```")).toBe(true);
    expect(check("~~~\n~~~")).toBe(true);
    expect(check("````\n```")).toBe(false);
    expect(check("```\n````")).toBe(true);
    expect(check("```\n```\n")).toBe(true);
    expect(check("```\ncode\n```")).toBe(false);
    expect(check("```\n\n```")).toBe(false);
    expect(check("```\n~~~")).toBe(false);
    expect(check("```")).toBe(false);
    expect(check("```\ntext")).toBe(false);

    const doc = Text.of(["```", "```"]);
    expect(isEmptyFenceBlock(doc, -1, 7)).toBe(false);
    expect(isEmptyFenceBlock(doc, 0, 8)).toBe(false);
    expect(isEmptyFenceBlock(doc, 2, 2)).toBe(false);
  });
});

describe("isTreeCompleteFor", () => {
  it("is true when the syntax tree covers the requested position", () => {
    const doc = "# Heading\n\nSome *markdown* text.\n";
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({
          base: markdownLanguage,
          extensions: basaltMarkdownExtensions,
        }),
      ],
    });
    const tree = syntaxTree(state);
    expect(tree.length).toBeGreaterThanOrEqual(doc.length);
    expect(isTreeCompleteFor(state, 0)).toBe(true);
    expect(isTreeCompleteFor(state, doc.length)).toBe(true);
    // Requests beyond the document clamp to the document length.
    expect(isTreeCompleteFor(state, doc.length + 10_000)).toBe(true);
  });

  it("is false before the tree reaches the requested position and true once parsed", () => {
    const doc = "word word word word word word\n\n".repeat(3000);
    const state = EditorState.create({
      doc,
      extensions: [
        markdown({
          base: markdownLanguage,
          extensions: basaltMarkdownExtensions,
        }),
      ],
    });
    const initial = syntaxTree(state).length;
    expect(initial).toBeLessThan(doc.length);
    expect(isTreeCompleteFor(state, doc.length)).toBe(false);
    expect(isTreeCompleteFor(state, initial)).toBe(true);
    expect(isTreeCompleteFor(state, initial + 1)).toBe(false);

    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    try {
      forceParsing(view, doc.length, 10_000);
      expect(isTreeCompleteFor(view.state, doc.length)).toBe(true);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});
