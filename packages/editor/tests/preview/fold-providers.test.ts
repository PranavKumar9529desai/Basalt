import { describe, expect, it } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import {
  codeFolding,
  foldable,
  foldedRanges,
} from "@codemirror/language";
import {
  collectFoldTargets,
  foldAllTargets,
  foldProviderFacet,
  foldsExtension,
  indentationFold,
  type FoldProvider,
} from "../../src/preview/folds";
import { calloutFoldOwnership } from "../../src/preview/callouts";
import { foldEffectsFor } from "../../src/preview/fold-state";

function stateFor(doc: string, extensions: Extension[] = []): EditorState {
  return EditorState.create({
    doc,
    extensions: [markdown(), codeFolding(), foldsExtension, ...extensions],
  });
}

function makeView(doc: string, extensions: Extension[] = []) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ parent, state: stateFor(doc, extensions) });
  return { view, parent };
}

function foldRanges(state: EditorState): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    ranges.push({ from, to });
  });
  return ranges;
}

describe("indentation fold provider", () => {
  it("folds an indented block up to the next line at the same depth", () => {
    const state = stateFor("top\n  a\n  b\nend");
    expect(foldable(state, 0, 3)).toEqual({ from: 3, to: 11 });
  });

  it("returns null when the next line is not deeper", () => {
    const state = stateFor("a\nb");
    expect(indentationFold.range(state, 0, 1)).toBeNull();
  });

  it("counts tabs with the editor tab size, not as one column", () => {
    const spaces = stateFor("  a\n    b\n  c");
    // Four spaces are deeper than the base column of two.
    expect(indentationFold.range(spaces, 0, 3)).toEqual({ from: 3, to: 9 });

    const tab = stateFor("  a\n\tb\n  c");
    // A tab at tabSize 4 is column 4, also deeper than two.
    expect(indentationFold.range(tab, 0, 3)).toEqual({ from: 3, to: 6 });
  });

  it("keeps blank lines inside the block (they never end it)", () => {
    const state = stateFor("a\n  b\n\n  c\nd");
    const line = state.doc.line(1);
    expect(indentationFold.range(state, line.from, line.to)).toEqual({
      from: line.to,
      to: state.doc.line(4).to,
    });
  });
});

describe("stock tree fallback", () => {
  it("still folds a nested list", () => {
    const state = stateFor("- a\n  - b\n  - c\n- d");
    expect(foldable(state, 0, 3)).toEqual({ from: 3, to: 15 });
  });

  it("still folds a nested blockquote", () => {
    const state = stateFor("> a\n> > b\n> > c\n> d");
    const range = foldable(state, 0, 3);
    expect(range).not.toBeNull();
    expect(range!.from).toBe(3);
    expect(range!.to).toBe(state.doc.length);
  });
});

describe("provider ordering", () => {
  it("runs the higher priority provider first, not the registration order", () => {
    const low: FoldProvider = {
      id: "low",
      priority: 0,
      range: () => ({ from: 1, to: 3 }),
    };
    const high: FoldProvider = {
      id: "high",
      priority: 10,
      range: () => ({ from: 1, to: 5 }),
    };
    const state = stateFor("a\nb\nc\nd\ne", [
      foldProviderFacet.of(low),
      foldProviderFacet.of(high),
    ]);
    expect(foldable(state, 0, 1)).toEqual({ from: 1, to: 5 });
  });

  it("skips a disabled provider", () => {
    const disabled: FoldProvider = {
      id: "disabled",
      priority: 10,
      enabled: () => false,
      range: () => ({ from: 1, to: 5 }),
    };
    const fallback: FoldProvider = {
      id: "fallback",
      priority: 0,
      range: () => ({ from: 1, to: 3 }),
    };
    const state = stateFor("a\nb\nc\nd\ne", [
      foldProviderFacet.of(disabled),
      foldProviderFacet.of(fallback),
    ]);
    expect(foldable(state, 0, 1)).toEqual({ from: 1, to: 3 });
  });

  it("outranks the stock heading service", () => {
    const provider: FoldProvider = {
      id: "custom",
      priority: 0,
      range: () => ({ from: 3, to: 4 }),
    };
    const state = stateFor("# A\nbody", [foldProviderFacet.of(provider)]);
    expect(foldable(state, 0, 3)).toEqual({ from: 3, to: 4 });
  });
});

describe("fold ownership", () => {
  it("excludes a callout header line but keeps body targets", () => {
    const state = stateFor("> [!note] T\n> - a\n>   - b\n>   - c", [
      calloutFoldOwnership,
    ]);
    const headerLine = state.doc.line(1);
    // The stock blockquote fold is still what `foldable` reports for the
    // header; ownership only suppresses generic chrome for that line.
    expect(foldable(state, headerLine.from, headerLine.to)).not.toBeNull();

    const targets = collectFoldTargets(state, 0, state.doc.length);
    expect(
      targets.every((t) => state.doc.lineAt(t.from).number !== 1),
    ).toBe(true);
    expect(targets).toContainEqual({ from: 17, to: state.doc.length });
  });
});

describe("fold restore validation", () => {
  it("drops a saved fold whose start line is no longer foldable", () => {
    const state = stateFor("plain\n\nbody");
    expect(foldEffectsFor(state, { lines: 3, folds: [{ from: 1, to: 2 }] }))
      .toEqual([]);
  });

  it("restores a valid fold and extends it to the saved end", () => {
    const state = stateFor("a\n  b\nc\nd");
    const effects = foldEffectsFor(state, {
      lines: 4,
      folds: [{ from: 1, to: 4 }],
    });
    expect(effects).toHaveLength(1);
    const restored = state.update({ effects }).state;
    expect(foldRanges(restored)).toEqual([{ from: 1, to: 9 }]);
  });
});

describe("foldAllTargets", () => {
  it("folds an indentation target", () => {
    const { view, parent } = makeView("a\n  b\n  c\nz");
    expect(foldAllTargets(view)).toBe(true);
    expect(foldRanges(view.state)).toEqual([{ from: 1, to: 9 }]);
    view.destroy();
    parent.remove();
  });

  it("does not fold a range nested inside the range it just folded", () => {
    const { view, parent } = makeView("a\n  b\n    c\n  d\nz");
    expect(foldAllTargets(view)).toBe(true);
    expect(foldRanges(view.state)).toEqual([{ from: 1, to: 15 }]);
    view.destroy();
    parent.remove();
  });

  it("skips an owned callout header but still folds its body", () => {
    const { view, parent } = makeView("> [!note] T\n> - a\n>   - b\n>   - c", [
      calloutFoldOwnership,
    ]);
    expect(foldAllTargets(view)).toBe(true);
    expect(foldRanges(view.state)).toEqual([
      { from: 17, to: view.state.doc.length },
    ]);
    view.destroy();
    parent.remove();
  });

  it("folds a 10k-line indented document within the scan bound", () => {
    const doc = ["root", ...Array.from({ length: 9998 }, () => "  x"), "end"]
      .join("\n");
    const { view, parent } = makeView(doc);
    const start = performance.now();
    expect(foldAllTargets(view)).toBe(true);
    const elapsed = performance.now() - start;
    console.log(
      `[foldAllTargets] 10000-line indented doc: ${elapsed.toFixed(1)}ms, folds=${foldedRanges(view.state).size}`,
    );
    // The provider caps one scan at 2000 lines. The block below the cap is
    // uniformly indented, so no later line has a deeper block to fold.
    expect(foldRanges(view.state)).toEqual([
      { from: view.state.doc.line(1).to, to: view.state.doc.line(2001).to },
    ]);
    expect(elapsed).toBeLessThan(2000);
    view.destroy();
    parent.remove();
  });
});
