/**
 * `inspectPreview` output contract — the reading the `preview_state` agent tool
 * serves.
 *
 * The failure that matters is a confident lie: a concealment reported as
 * ordinary, an atomic range that is not actually atomic, or two replaces
 * fighting over one range and rendering a broken line. Each case is pinned
 * against a real build, not a hand-written decoration list.
 */
import { describe, expect, it } from "vitest";
import { Decoration, type DecorationSet } from "@codemirror/view";
import { buildPreviewState } from "../../src/preview/collector";
import { inspectPreview } from "../../src/preview/inspect";
import type { PreviewBuild } from "../../src/preview/collector";
import { testMarkdownFixture } from "../_helpers";

function inspect(
  doc: string,
  options: { selection?: number; focused?: boolean; limit?: number } = {},
) {
  const { state } = testMarkdownFixture(doc, {
    selection: options.selection,
    focused: options.focused,
  });
  const build = buildPreviewState(state, options.focused ?? true);
  return inspectPreview(state, build, {
    domFocus: options.focused ?? true,
    limit: options.limit,
  });
}

describe("inspectPreview — concealment", () => {
  it("reports concealed delimiters with their document text and atomic membership", () => {
    const doc = "**bold**\nplain";
    const inspection = inspect(doc, { selection: doc.length });
    // Both `**` pairs, text preserved, each also an atomic range.
    expect(
      inspection.concealed.items.map(({ from, to, text, atomic }) => ({
        from,
        to,
        text,
        atomic,
      })),
    ).toEqual([
      { from: 0, to: 2, text: "**", atomic: true },
      { from: 6, to: 8, text: "**", atomic: true },
    ]);
    expect(inspection.counts.concealed).toBe(2);
    expect(inspection.counts.atomic).toBeGreaterThanOrEqual(2);
  });

  it("reports the caret line as revealed, with the mark that reveals it", () => {
    const doc = "**bold** text";
    const inspection = inspect(doc, { selection: 4 });
    expect(inspection.cursor.concealed).toBe(false);
    expect(inspection.cursor.marks).toContain("cm-live-inline-mark");
  });

  it("keeps the caret line concealed in a blurred pane", () => {
    const doc = "**bold** text";
    const inspection = inspect(doc, { selection: 4, focused: false });
    expect(inspection.focus).toEqual({ built: false, dom: false });
    expect(inspection.cursor.concealed).toBe(true);
    expect(inspection.cursor.marks).not.toContain("cm-live-inline-mark");
  });

  it("clamps the concealed list without pretending it saw everything", () => {
    const doc = "**a** **b** **c**\nplain";
    const inspection = inspect(doc, { selection: doc.length, limit: 1 });
    expect(inspection.concealed.items).toHaveLength(1);
    expect(inspection.concealed.total).toBeGreaterThan(1);
    expect(inspection.concealed.truncated).toBe(true);
  });
});

describe("inspectPreview — kinds survive bundler class renaming", () => {
  /** A span whose class name is not `MarkDecoration`, as a bundled dependency
   *  produces (`_MarkDecoration`). Classification must follow the runtime
   *  fields, not the name — the name-based version reported this as a replace. */
  class AliasedSpan extends Decoration {
    constructor(spec: Record<string, unknown>) {
      super(-1, 1, null, spec);
    }
    eq(): boolean {
      return false;
    }
  }

  it("classifies by runtime fields, not constructor names", () => {
    const state = testMarkdownFixture("abcdefgh").state;
    const decorations: DecorationSet = Decoration.set(
      [
        new AliasedSpan({ class: "cm-live-em" }).range(0, 4),
        Decoration.line({ class: "cm-live-heading-1" }).range(6),
        Decoration.replace({}).range(7, 8),
      ],
      true,
    );
    const build: PreviewBuild = {
      decorations,
      atomicRanges: Decoration.set([Decoration.replace({}).range(7, 8)]),
      revealSpans: [],
      codeBlockRanges: [],
      window: { from: 0, to: state.doc.length },
      hasFocus: true,
      mode: "window",
      complete: true,
    };
    const inspection = inspectPreview(state, build, { domFocus: true });
    expect(inspection.counts.marks).toBe(1);
    expect(inspection.counts.lines).toBe(1);
    expect(inspection.counts.concealed).toBe(1);
  });
});

describe("inspectPreview — replace overlaps", () => {
  it("reports no overlap for a quoted fence (prefix and fence have one owner each)", () => {
    const doc = "> ```js\n> const a = 1;\n> ```\n\nafter";
    const inspection = inspect(doc, { selection: doc.length });
    expect(inspection.overlaps).toEqual([]);
  });

  it("detects two replaces over one range", () => {
    // CM renders this as a broken line; the reporter must name both ranges.
    const hide = Decoration.replace({});
    const state = testMarkdownFixture("abcdefghij").state;
    const build: PreviewBuild = {
      decorations: Decoration.set(
        [hide.range(0, 4), hide.range(2, 6)],
        true,
      ),
      atomicRanges: Decoration.none,
      revealSpans: [],
      codeBlockRanges: [],
      window: { from: 0, to: state.doc.length },
      hasFocus: true,
      mode: "window",
      complete: true,
    };
    const inspection = inspectPreview(state, build, { domFocus: true });
    expect(inspection.overlaps).toEqual([
      {
        first: { from: 0, to: 4, what: "hide" },
        second: { from: 2, to: 6, what: "hide" },
      },
    ]);
  });
});
