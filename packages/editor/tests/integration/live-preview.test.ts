/**
 * Phase 6 — full-pipeline integration test for `src/preview/live-preview.ts`.
 *
 * Drives the entire decoration engine through `livePreviewPlugin` +
 * `testMarkdownFixture` (a real `EditorState.create`, real StateField build) and
 * asserts the end-to-end report with the `expect(report).toHave*` matchers. This verifies the
 * seam between the individual handlers and the field, not just each handler in
 * isolation.
 *
 * State-level notes: the field starts unfocused (`focused=false`), so live mode
 * behaves like an unfocused editor for block widgets. The WYSIWYG reveal remains:
 * a block widget/header is only rendered when the caret is OUTSIDE the block.
 * Reading mode forces full render regardless of caret — the never-raw invariant
 * under ADR-022.
 */
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import {
  inlineDecorations,
  livePreviewField,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { testMarkdownFixture } from "../_helpers";

describe("live-preview full pipeline — default (live) state", () => {
  it("produces a complete report and records the fenced code-block range", () => {
    const doc = "```js\ncode\n```";
    const { report } = testMarkdownFixture(doc);
    expect(report.complete).toBe(true);
    expect(report.codeBlockRanges).toEqual([{ from: 0, to: doc.length }]);
  });

  it("mutes the # marker on the heading line classes and block-mark", () => {
    const { report } = testMarkdownFixture("# Heading", { selection: 0 });
    expect(report);
    expect(report).toHaveLineClass(0, "cm-live-heading-1");
    expect(report).toHaveMark(0, 2, "cm-live-block-mark");
  });

  it("renders inline marks for a paragraph (strong / highlight / wikilink / code)", () => {
    const doc = "**bold** ==hl== [[note]] `code`";
    const { report } = testMarkdownFixture(doc);
    expect(report);
    expect(report).toHaveMark(0, 8, "cm-live-strong");
    expect(report).toHaveMark(9, 15, "cm-live-highlight");
    expect(report).toHaveMark(16, 24, "cm-live-wikilink");
    expect(report).toHaveMark(25, 31, "cm-live-inline-code");
  });

  it("renders a highlight spanning soft line breaks as one block", () => {
    // Trailing paragraph so the caret can sit outside the highlight; the closer
    // line only collapses while the caret is not on it.
    const doc = "==🟡 color\nmulti line text\nmulti line text\n==\n\nafter";
    const { state, report } = testMarkdownFixture(doc, {
      selection: doc.length,
    });
    expect(report);
    const closerLine = state.doc.line(4);
    expect(report).toHaveMark(
      0,
      closerLine.to,
      "cm-live-highlight cm-live-highlight-yellow cm-live-highlight-multiline",
    );
    // The closer's own line is source only: its line break + `==` collapse.
    expect(report).toHaveReplace(
      closerLine.from - 1,
      closerLine.to,
      "HighlightCollapseWidget",
    );
    // A line of exactly `==` is never a setext heading underline.
    expect(
      report.lineClasses.some((entry) => entry.class === "cm-live-heading-1"),
    ).toBe(false);
  });

  it("decorates the bullet when caret does not touch the marker", () => {
    const doc = "- a\n- b";
    const { report } = testMarkdownFixture(doc, { selection: 0 }); // caret on first item
    expect(report);
    expect(report).toHaveLineClass(0, "cm-live-list-depth-1");
    // first line's bullet touches caret (raw marker), second is marked with cm-live-list-bullet
    expect(report).toHaveMark(4, 5, "cm-live-list-bullet");
  });

  it("keeps the bullet decorated when caret is at the start of the item text", () => {
    const doc = "- a\n- b";
    const { report } = testMarkdownFixture(doc, { selection: 2 }); // caret directly before "a"
    expect(report).toHaveMark(0, 1, "cm-live-list-bullet");
    expect(report).toHaveMark(4, 5, "cm-live-list-bullet");
  });

  it("conceals the fence text and floats the flair only when the caret is outside (live)", () => {
    const doc = "before\n```js\ncode\n```";
    const { report } = testMarkdownFixture(doc, { selection: 0 }); // caret in "before"
    expect(report).toHaveHide(7, 12);
    expect(report).toHaveReplace(12, 12, "CodeFlairWidget");
  });

  it("keeps a fenced block raw when the caret is inside it (live reveal)", () => {
    const doc = "```js\ncode\n```";
    const { report } = testMarkdownFixture(doc, { selection: 5 }); // caret inside
    expect(report.replaces.some((r) => r.hidden)).toBe(false);
    expect(report.replaces.some((r) => r.widget === "CodeFlairWidget")).toBe(
      false,
    );
  });
});

describe("live-preview full pipeline — mounted view", () => {
  it("renders the inline tier and the block tier from one extension stack", () => {
    const doc =
      "# Heading\n\nplain **bold**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\ntail";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: createEditorExtensions({
        onFetchLinks: async () => [],
        onFetchTags: async () => [],
        onOpenLink: () => {},
      }),
    });
    ensureCompleteParse(state);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    try {
      forceCompleteParse(view);
      view.dispatch({ effects: setPreviewFocus.of(true) });

      // Both tiers reached the DOM in the same frame.
      expect(view.dom.querySelector(".cm-live-heading-1")).not.toBeNull();
      expect(view.dom.querySelector(".cm-live-strong")).not.toBeNull();
      expect(view.dom.querySelector(".cm-table-block")).not.toBeNull();

      // Tier split: widget replaces are block decorations; everything else is
      // the inline plugin's.
      view.state
        .field(livePreviewField)
        .blockDecorations.between(0, doc.length, (_from, _to, deco) => {
          expect(deco.spec.widget).toBeDefined();
        });
      expect(
        view.plugin(inlineDecorations)!.decorations.size,
      ).toBeGreaterThan(0);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});

describe("live-preview full pipeline — reading mode (never raw)", () => {
  it("conceals the heading marker even with the caret on the heading", () => {
    const { report } = testMarkdownFixture("# Heading", {
      renderMode: "reading",
      selection: 0,
    });
    expect(report);
    expect(report).toHaveLineClass(0, "cm-live-heading-1");
    expect(report).toHaveHide(0, 2);
  });

  it("renders a code header widget even with the caret inside the block", () => {
    const doc = "```js\ncode\n```";
    const { report } = testMarkdownFixture(doc, {
      renderMode: "reading",
      selection: 5,
    });
    expect(report).toHaveReplace(5, 5, "CodeFlairWidget");
  });

  it("renders a callout header with the caret off the first line (reading)", () => {
    const doc = "> [!note] Title\n> body";
    // caret on the body line; the callout header widget replaces the marker line
    const { report } = testMarkdownFixture(doc, {
      renderMode: "reading",
      selection: 17,
    });
    expect(report);
    expect(report).toHaveLineClass(16, "cm-callout");
    expect(report).toHaveReplace(0, 15, "CalloutHeaderWidget");
  });
});
