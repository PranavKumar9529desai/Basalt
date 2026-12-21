/**
 * Scroll-time stability policies.
 *
 * Two rules keep a scroll from repainting (and popping blocks out of) the
 * page: the window-sync plugin ignores scrolls inside the decorated band, and
 * the field keeps the previous decoration set when a rebuild's parse stopped
 * short — instead of publishing a set that dropped every block straddling the
 * frontier. Both are pure decisions, asserted here without a view.
 */
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import {
  shouldKeepPreviousBuild,
  withinRequestedBand,
} from "../../src/preview/live-preview";
import type { PreviewBuild } from "../../src/preview/collector";
import { mediaBlockSpec } from "../../src/block-widgets/media-widget";
import { dqlBlockSpec } from "../../src/block-widgets/dql-widget";
import type { BlockSource } from "../../src/block-widgets/registry";

function build(overrides: Partial<PreviewBuild> = {}): PreviewBuild {
  return {
    decorations: Decoration.none,
    inlineDecorations: Decoration.none,
    blockDecorations: Decoration.none,
    atomicRanges: Decoration.none,
    revealSpans: [],
    codeBlockRanges: [],
    window: { from: 100, to: 900 },
    hasFocus: false,
    mode: "window",
    complete: true,
    ...overrides,
  };
}

function linesDoc(count: number): EditorState {
  return EditorState.create({
    doc: Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n"),
  });
}

function longLinesDoc(count: number, lineChars: number): EditorState {
  return EditorState.create({
    doc: Array.from({ length: count }, () => "x".repeat(lineChars)).join("\n"),
  });
}

/** Position-only cases target the coverage and flag logic, not the bound. */
const flatDoc = EditorState.create({ doc: "x".repeat(4096) }).doc;

describe("shouldKeepPreviousBuild", () => {
  it("keeps the fuller set when a scroll-time rebuild is truncated", () => {
    const previous = build({ window: { from: 0, to: 2000 } });
    const next = build({
      window: { from: 400, to: 700 },
      complete: false,
    });
    expect(
      shouldKeepPreviousBuild(flatDoc, previous, next, { from: 600, to: 700 }, false),
    ).toBe(true);
  });

  it("refuses to retain an oversized span when the rebuild is truncated", () => {
    const state = linesDoc(200);
    const doc = state.doc;
    const covered = { from: doc.line(90).from, to: doc.line(95).to };
    const previous = build({ window: { from: 0, to: doc.length } });
    const next = build({ window: covered, complete: false });
    expect(shouldKeepPreviousBuild(doc, previous, next, covered, false)).toBe(
      false,
    );
  });

  it("retains a bounded span when the rebuild is truncated", () => {
    const state = linesDoc(200);
    const doc = state.doc;
    const covered = { from: doc.line(90).from, to: doc.line(95).to };
    const previous = build({
      window: { from: doc.line(60).from, to: doc.line(120).to },
    });
    const next = build({ window: covered, complete: false });
    expect(shouldKeepPreviousBuild(doc, previous, next, covered, false)).toBe(
      true,
    );
  });

  it("retains a whole-note span when the whole small note is covered", () => {
    const state = linesDoc(20);
    const doc = state.doc;
    const all = { from: 0, to: doc.length };
    expect(
      shouldKeepPreviousBuild(
        doc,
        build({ window: all }),
        build({ window: all, complete: false }),
        all,
        false,
      ),
    ).toBe(true);
  });

  it("does not bound the document-mode export path", () => {
    const state = linesDoc(200);
    const doc = state.doc;
    const all = { from: 0, to: doc.length };
    const covered = { from: doc.line(90).from, to: doc.line(95).to };
    expect(
      shouldKeepPreviousBuild(
        doc,
        build({ window: all, mode: "document" }),
        build({ window: all, mode: "document", complete: false }),
        covered,
        false,
      ),
    ).toBe(true);
  });

  it("publishes when the document changed, even if truncated", () => {
    const previous = build();
    const next = build({ window: { from: 400, to: 700 }, complete: false });
    expect(
      shouldKeepPreviousBuild(flatDoc, previous, next, { from: 600, to: 700 }, true),
    ).toBe(false);
  });

  it("publishes on the next truncated rebuild so the parse keeps moving", () => {
    const previous = build({ complete: false });
    const next = build({ window: { from: 400, to: 700 }, complete: false });
    expect(
      shouldKeepPreviousBuild(flatDoc, previous, next, { from: 600, to: 700 }, false),
    ).toBe(false);
  });

  it("publishes when the previous set no longer covers what is visible", () => {
    const previous = build({ window: { from: 0, to: 900 } });
    const next = build({ window: { from: 700, to: 1800 }, complete: false });
    expect(
      shouldKeepPreviousBuild(flatDoc, previous, next, { from: 1200, to: 1400 }, false),
    ).toBe(false);
  });

  it("publishes when the visible range is entirely outside the previous set", () => {
    const previous = build({ window: { from: 0, to: 500 } });
    const next = build({ window: { from: 900, to: 1800 }, complete: false });
    expect(
      shouldKeepPreviousBuild(flatDoc, previous, next, { from: 1000, to: 1200 }, false),
    ).toBe(false);
  });

  it("keeps when the previous set still covers a partly shifted window", () => {
    const previous = build({ window: { from: 0, to: 2000 } });
    const next = build({ window: { from: 1500, to: 3500 }, complete: false });
    expect(
      shouldKeepPreviousBuild(flatDoc, previous, next, { from: 1600, to: 1900 }, false),
    ).toBe(true);
  });

  it("publishes a complete rebuild", () => {
    expect(
      shouldKeepPreviousBuild(flatDoc, build(), build(), { from: 200, to: 400 }, false),
    ).toBe(false);
  });
});

describe("withinRequestedBand", () => {
  it("absorbs a scroll that stays inside the decorated window", () => {
    const state = linesDoc(100);
    const decorated = {
      from: state.doc.line(10).from,
      to: state.doc.line(80).to,
    };
    const coverage = {
      from: state.doc.line(30).from,
      to: state.doc.line(60).to,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(true);
  });

  it("narrows a whole-note span that dwarfs a small covered region", () => {
    const state = linesDoc(200);
    const decorated = { from: 0, to: state.doc.length };
    const coverage = {
      from: state.doc.line(90).from,
      to: state.doc.line(95).to,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(false);
  });

  it("narrows a whole-note span made of a few very long lines", () => {
    const state = longLinesDoc(4, 500_000);
    const decorated = { from: 0, to: state.doc.length };
    const coverage = {
      from: state.doc.line(2).from,
      to: state.doc.line(2).from + 100,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(false);
  });

  it("absorbs a bounded window of 300-character lines under the character cap", () => {
    const state = longLinesDoc(200, 300);
    const decorated = {
      from: state.doc.line(30).from,
      to: state.doc.line(140).to,
    };
    const coverage = {
      from: state.doc.line(75).from,
      to: state.doc.line(95).to,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(true);
  });

  it("absorbs an ordinary bounded window under the character cap", () => {
    const state = linesDoc(200);
    const decorated = {
      from: state.doc.line(30).from,
      to: state.doc.line(140).to,
    };
    const coverage = {
      from: state.doc.line(75).from,
      to: state.doc.line(95).to,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(true);
  });

  it("exempts document mode from the window bound", () => {
    const state = linesDoc(200);
    const decorated = { from: 0, to: state.doc.length };
    const coverage = {
      from: state.doc.line(90).from,
      to: state.doc.line(95).to,
    };
    expect(
      withinRequestedBand(state.doc, decorated, coverage, "document"),
    ).toBe(true);
  });

  it("absorbs a bounded span as wide as the window contract allows", () => {
    const state = linesDoc(200);
    const decorated = {
      from: state.doc.line(30).from,
      to: state.doc.line(140).to,
    };
    const coverage = {
      from: state.doc.line(75).from,
      to: state.doc.line(95).to,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(true);
  });

  it("keeps a whole-note span when the whole small note is covered", () => {
    const state = linesDoc(20);
    const decorated = { from: 0, to: state.doc.length };
    const coverage = { from: 0, to: state.doc.length };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(true);
  });

  it("re-requests once the viewport leaves the band", () => {
    const state = linesDoc(100);
    const decorated = {
      from: state.doc.line(10).from,
      to: state.doc.line(80).to,
    };
    const coverage = {
      from: state.doc.line(20).from,
      to: state.doc.line(60).to,
    };
    expect(withinRequestedBand(state.doc, decorated, coverage)).toBe(false);
  });

  it("never absorbs when the decorated window is narrower than the band", () => {
    const state = linesDoc(100);
    const decorated = {
      from: state.doc.line(20).from,
      to: state.doc.line(25).to,
    };
    expect(
      withinRequestedBand(state.doc, decorated, {
        from: state.doc.line(22).from,
        to: state.doc.line(23).to,
      }),
    ).toBe(false);
  });

  it("treats the document edges as satisfied", () => {
    const state = linesDoc(100);
    expect(
      withinRequestedBand(
        state.doc,
        { from: state.doc.line(1).from, to: state.doc.line(60).to },
        { from: state.doc.line(1).from, to: state.doc.line(40).to },
      ),
    ).toBe(true);
    expect(
      withinRequestedBand(
        state.doc,
        { from: state.doc.line(40).from, to: state.doc.line(100).to },
        { from: state.doc.line(60).from, to: state.doc.line(100).to },
      ),
    ).toBe(true);
  });
});

describe("pre-mount height estimates", () => {
  it("gives a query block a box before its results exist", () => {
    const text = '```dql\nTABLE FROM "docs"\n```';
    const source: BlockSource = {
      text,
      content: text,
      prefix: "",
      body: 'TABLE FROM "docs"',
      info: "dql",
      from: 0,
      to: text.length,
      mode: "live",
      raw: false,
      revealed: false,
      write: (content) => content,
    };
    expect(dqlBlockSpec.height(source)).toBeGreaterThan(0);
  });

  it("gives an image embed a box before the file decodes", () => {
    const text = "[[pic.png]]";
    const source: BlockSource = {
      text,
      content: text,
      prefix: "",
      body: text,
      info: "!pic.png",
      from: 0,
      to: text.length,
      mode: "live",
      raw: false,
      revealed: false,
      write: (content) => content,
    };
    expect(mediaBlockSpec.height(source)).toBeGreaterThan(0);
  });

  it("prefers declared dimensions for an image embed", () => {
    const text = "[[pic.png|320x180]]";
    const source: BlockSource = {
      text,
      content: text,
      prefix: "",
      body: text,
      info: "!pic.png",
      from: 0,
      to: text.length,
      mode: "live",
      raw: false,
      revealed: false,
      write: (content) => content,
    };
    expect(mediaBlockSpec.height(source)).toBe(180);
  });
});
