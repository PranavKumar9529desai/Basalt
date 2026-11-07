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
import { EmbedMediaWidget } from "../../src/input/embed-media";
import { DqlResultWidget } from "../../src/block-widgets/dql-widget";

function build(overrides: Partial<PreviewBuild> = {}): PreviewBuild {
  return {
    decorations: Decoration.none,
    atomicRanges: Decoration.none,
    codeBlockRanges: [],
    widgetModels: {},
    window: { from: 100, to: 900 },
    hasFocus: false,
    mode: "window",
    complete: true,
    parsedTo: 900,
    mapped: false,
    ...overrides,
  };
}

function linesDoc(count: number): EditorState {
  return EditorState.create({
    doc: Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n"),
  });
}

describe("shouldKeepPreviousBuild", () => {
  it("keeps the fuller set when a scroll-time rebuild is truncated", () => {
    const previous = build({ window: { from: 0, to: 2000 } });
    const next = build({
      window: { from: 1000, to: 3000 },
      complete: false,
      parsedTo: 1400,
    });
    expect(shouldKeepPreviousBuild(previous, next, false)).toBe(true);
  });

  it("publishes when the document changed, even if truncated", () => {
    const previous = build();
    const next = build({ complete: false, parsedTo: 500 });
    expect(shouldKeepPreviousBuild(previous, next, true)).toBe(false);
  });

  it("publishes on the next truncated rebuild so the parse keeps moving", () => {
    const previous = build({ complete: false, parsedTo: 500, mapped: true });
    const next = build({ complete: false, parsedTo: 700 });
    expect(shouldKeepPreviousBuild(previous, next, false)).toBe(false);
  });

  it("publishes when the previous set does not cover the new window", () => {
    const previous = build({ window: { from: 0, to: 500 } });
    const next = build({ window: { from: 900, to: 1800 }, complete: false });
    expect(shouldKeepPreviousBuild(previous, next, false)).toBe(false);
  });

  it("publishes a complete rebuild", () => {
    expect(shouldKeepPreviousBuild(build(), build(), false)).toBe(false);
  });
});

describe("withinRequestedBand", () => {
  it("absorbs a scroll that stays inside the decorated window", () => {
    const state = linesDoc(100);
    const decorated = {
      from: state.doc.line(10).from,
      to: state.doc.line(50).to,
    };
    const next = {
      from: state.doc.line(26).from,
      to: state.doc.line(34).to,
    };
    expect(withinRequestedBand(state.doc, decorated, next)).toBe(true);
  });

  it("re-requests once the viewport leaves the band", () => {
    const state = linesDoc(100);
    const decorated = {
      from: state.doc.line(10).from,
      to: state.doc.line(50).to,
    };
    const next = {
      from: state.doc.line(24).from,
      to: state.doc.line(34).to,
    };
    expect(withinRequestedBand(state.doc, decorated, next)).toBe(false);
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
});

describe("pre-mount height estimates", () => {
  it("gives a query block a box before its results exist", () => {
    const widget = new DqlResultWidget("task where done", undefined, undefined);
    expect(widget.estimatedHeight).toBeGreaterThan(0);
  });

  it("gives an image embed a box before the file decodes", () => {
    const widget = new EmbedMediaWidget("/assets/pic.png", "pic.png");
    expect(widget.estimatedHeight).toBeGreaterThan(0);
  });

  it("prefers declared dimensions for an image embed", () => {
    const widget = new EmbedMediaWidget(
      "/assets/pic.png",
      "pic.png",
      undefined,
      undefined,
      false,
      { width: 320, height: 180 },
    );
    expect(widget.estimatedHeight).toBe(180);
  });
});
