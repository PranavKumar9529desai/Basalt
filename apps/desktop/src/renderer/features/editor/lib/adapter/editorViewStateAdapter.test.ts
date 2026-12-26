import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState, Text } from "@codemirror/state";
import { codeFolding } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import {
  EditorScrollRestorer,
  EditorViewStateAdapter,
  resolveOpenViewState,
  sanitizeMarkdownViewState,
} from "./editorViewStateAdapter";

describe("EditorViewStateAdapter", () => {
  describe("sanitize", () => {
    it("clamps selection offsets exceeding document length", () => {
      const doc = Text.of(["line 1", "line 2"]); // length: 13
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        selection: { anchor: 9999, head: 8888 },
        scroll: { top: 50, anchorLine: 1, anchorOffset: 0 },
      });

      expect(sanitized.selection.anchor).toBe(13);
      expect(sanitized.selection.head).toBe(13);
    });

    it("clamps negative offsets to 0", () => {
      const doc = Text.of(["hello world"]);
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        selection: { anchor: -50, head: -10 },
        scroll: { top: -20, anchorLine: -2, anchorOffset: -5 },
      });

      expect(sanitized.selection.anchor).toBe(0);
      expect(sanitized.selection.head).toBe(0);
      expect(sanitized.scroll.top).toBe(0);
      expect(sanitized.scroll.anchorLine).toBe(1);
      expect(sanitized.scroll.anchorOffset).toBe(0);
    });

    it("defaults the caret to the body start for a note with frontmatter", () => {
      const doc = Text.of(["---", "title: x", "---", "", "# Heading"]);
      const sanitized = EditorViewStateAdapter.sanitize(doc, undefined);

      expect(sanitized.selection).toEqual({
        anchor: doc.line(5).from,
        head: doc.line(5).from,
      });
    });

    it("moves a saved caret inside the frontmatter to the body start", () => {
      const doc = Text.of(["---", "title: x", "---", "", "# Heading"]);
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        selection: { anchor: 0, head: 0 },
      });

      expect(sanitized.selection).toEqual({
        anchor: doc.line(5).from,
        head: doc.line(5).from,
      });
    });

    it("keeps a source-mode caret on the frontmatter", () => {
      const doc = Text.of(["---", "title: x", "---", "", "# Heading"]);
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        selection: { anchor: 0, head: 0 },
        sourceMode: true,
      });

      expect(sanitized.selection).toEqual({ anchor: 0, head: 0 });
    });

    it("keeps a saved caret that is already in the body", () => {
      const doc = Text.of(["---", "title: x", "---", "", "# Heading"]);
      const body = doc.line(5).from;
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        selection: { anchor: body + 2, head: body + 4 },
      });

      expect(sanitized.selection).toEqual({
        anchor: body + 2,
        head: body + 4,
      });
    });

    it("discards folds if document line count changed externally", () => {
      const doc = Text.of(["line 1", "line 2", "line 3"]); // lines: 3
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        folds: {
          lines: 10, // previous line count was 10
          folds: [{ from: 2, to: 5 }],
        },
      });

      expect(sanitized.folds).toBeUndefined();
    });

    it("preserves folds when line count matches", () => {
      const doc = Text.of(["line 1", "line 2", "line 3"]); // lines: 3
      const sanitized = EditorViewStateAdapter.sanitize(doc, {
        folds: {
          lines: 3,
          folds: [{ from: 1, to: 2 }],
        },
      });

      expect(sanitized.folds).toEqual({
        lines: 3,
        folds: [{ from: 1, to: 2 }],
      });
    });

    it("restores the per-file Properties collapse state", () => {
      const sanitized = EditorViewStateAdapter.sanitize(Text.of(["x"]), {
        version: 2,
        propertiesCollapsed: true,
      });

      expect(sanitized.version).toBe(2);
      expect(sanitized.propertiesCollapsed).toBe(true);
    });

    it("treats legacy state and non-boolean properties as expanded", () => {
      const sanitized = EditorViewStateAdapter.sanitize(Text.of(["x"]), {
        folds: { lines: 1, folds: [] },
        propertiesCollapsed: "yes",
      });

      expect(sanitized.version).toBe(2);
      expect(sanitized.propertiesCollapsed).toBe(false);
    });
  });

  describe("preapplyFolds", () => {
    it("returns unchanged state when no folds provided", () => {
      const state = EditorState.create({
        doc: "test",
        extensions: [codeFolding()],
      });
      const next = EditorViewStateAdapter.preapplyFolds(state);
      expect(next).toBe(state);
    });

    it("applies valid fold ranges atomically", () => {
      const doc = "# Heading\n\nBody content\n\n# Next";
      const state = EditorState.create({ doc, extensions: [codeFolding()] });
      const next = EditorViewStateAdapter.preapplyFolds(state, {
        lines: 5,
        folds: [{ from: 1, to: 3 }],
      });
      expect(next).toBeDefined();
    });
  });

  describe("sanitizeMarkdownViewState standalone", () => {
    it("delegates to EditorViewStateAdapter.sanitize", () => {
      const doc = Text.of(["test"]);
      const res = sanitizeMarkdownViewState(doc, {
        selection: { anchor: 2, head: 2 },
      });
      expect(res.selection).toEqual({ anchor: 2, head: 2 });
    });
  });
});

describe("resolveOpenViewState", () => {
  const frontmatterDoc = Text.of([
    "---",
    "title: x",
    "---",
    "",
    "# Heading",
  ]);
  const body = frontmatterDoc.line(5).from;

  it.each([
    {
      name: "uses tab state when both tab and disk state exist",
      tab: {
        type: "markdown",
        selection: { anchor: body + 1, head: body + 1 },
        scroll: { top: 40, anchorLine: 5, anchorOffset: 0 },
        propertiesCollapsed: true,
        folds: { lines: 5, folds: [{ from: 1, to: 2 }] },
      },
      disk: {
        type: "markdown",
        selection: { anchor: body + 2, head: body + 2 },
        scroll: { top: 80, anchorLine: 4, anchorOffset: 3 },
        propertiesCollapsed: false,
        folds: { lines: 5, folds: [{ from: 3, to: 4 }] },
      },
      expected: {
        origin: "tab",
        selection: { anchor: body + 1, head: body + 1 },
        scroll: { top: 40, anchorLine: 5, anchorOffset: 0 },
        propertiesCollapsed: true,
        folds: { lines: 5, folds: [{ from: 1, to: 2 }] },
        needsScrollRestore: true,
      },
    },
    {
      name: "falls back to disk state when tab state is missing",
      tab: undefined,
      disk: {
        type: "markdown",
        selection: { anchor: body + 2, head: body + 2 },
        scroll: { top: 80, anchorLine: 4, anchorOffset: 3 },
        propertiesCollapsed: true,
        folds: { lines: 5, folds: [{ from: 3, to: 4 }] },
      },
      expected: {
        origin: "disk",
        selection: { anchor: body + 2, head: body + 2 },
        scroll: { top: 80, anchorLine: 4, anchorOffset: 3 },
        propertiesCollapsed: true,
        folds: { lines: 5, folds: [{ from: 3, to: 4 }] },
        needsScrollRestore: true,
      },
    },
    {
      name: "treats a null tab state as absent",
      tab: null,
      disk: {
        type: "markdown",
        selection: { anchor: body + 3, head: body + 3 },
        scroll: { top: 10, anchorLine: 1, anchorOffset: 0 },
      },
      expected: {
        origin: "disk",
        selection: { anchor: body + 3, head: body + 3 },
        scroll: { top: 10, anchorLine: 1, anchorOffset: 0 },
        propertiesCollapsed: false,
        folds: undefined,
        needsScrollRestore: true,
      },
    },
    {
      name: "does not merge disk fields into a partial tab state",
      tab: { type: "markdown", propertiesCollapsed: true },
      disk: {
        type: "markdown",
        selection: { anchor: body + 2, head: body + 2 },
        scroll: { top: 80, anchorLine: 4, anchorOffset: 3 },
        folds: { lines: 5, folds: [{ from: 3, to: 4 }] },
      },
      expected: {
        origin: "tab",
        selection: { anchor: body, head: body },
        scroll: { top: 0, anchorLine: 1, anchorOffset: 0 },
        propertiesCollapsed: true,
        folds: undefined,
        needsScrollRestore: false,
      },
    },
  ])("$name", ({ tab, disk, expected }) => {
    const resolved = resolveOpenViewState(frontmatterDoc, tab, disk);

    expect(resolved.origin).toBe(expected.origin);
    expect(resolved.record.selection).toEqual(expected.selection);
    expect(resolved.record.scroll).toEqual(expected.scroll);
    expect(resolved.propertiesCollapsed).toBe(expected.propertiesCollapsed);
    expect(resolved.folds).toEqual(expected.folds);
    expect(resolved.needsScrollRestore).toBe(expected.needsScrollRestore);
  });

  it.each([
    {
      name: "clamps selection offsets above document length",
      doc: Text.of(["line 1", "line 2"]),
      raw: {
        type: "markdown",
        selection: { anchor: 9999, head: 8888 },
        scroll: { top: 50, anchorLine: 1, anchorOffset: 0 },
      },
      expected: { anchor: 13, head: 13 },
    },
    {
      name: "clamps negative selection offsets to zero",
      doc: Text.of(["hello world"]),
      raw: {
        type: "markdown",
        selection: { anchor: -50, head: -10 },
      },
      expected: { anchor: 0, head: 0 },
    },
    {
      name: "derives a missing head from the clamped anchor",
      doc: Text.of(["line 1", "line 2"]),
      raw: {
        type: "markdown",
        selection: { anchor: 9999 },
      },
      expected: { anchor: 13, head: 13 },
    },
  ])("$name", ({ doc, raw, expected }) => {
    const resolved = resolveOpenViewState(doc, raw, undefined);
    expect(resolved.record.selection).toEqual(expected);
  });

  it.each([
    {
      name: "clamps negative scroll values to defaults",
      raw: {
        type: "markdown",
        scroll: { top: -20, anchorLine: -2, anchorOffset: -5 },
      },
      expected: { top: 0, anchorLine: 1, anchorOffset: 0 },
    },
    {
      name: "clamps anchorLine to the document line count",
      raw: {
        type: "markdown",
        scroll: { top: 50, anchorLine: 99, anchorOffset: 4 },
      },
      expected: { top: 50, anchorLine: 2, anchorOffset: 4 },
    },
    {
      name: "defaults missing scroll fields",
      raw: {
        type: "markdown",
        scroll: { top: 12 },
      },
      expected: { top: 12, anchorLine: 1, anchorOffset: 0 },
    },
  ])("scroll $name", ({ raw, expected }) => {
    const resolved = resolveOpenViewState(
      Text.of(["line 1", "line 2"]),
      raw,
      undefined,
    );
    expect(resolved.record.scroll).toEqual(expected);
  });

  it.each([
    {
      name: "defaults the caret to body start for frontmatter notes",
      doc: Text.of(["---", "title: x", "---", "", "# Heading"]),
      raw: undefined,
      expected: { line: 5 } as const,
    },
    {
      name: "moves a saved caret inside the frontmatter to body start",
      doc: Text.of(["---", "title: x", "---", "", "# Heading"]),
      raw: {
        type: "markdown",
        selection: { anchor: 0, head: 2 },
      },
      expected: { line: 5 } as const,
    },
    {
      name: "skips blank lines after the closing fence",
      doc: Text.of(["---", "title: x", "---", "", "", "# Heading"]),
      raw: undefined,
      expected: { line: 6 } as const,
    },
    {
      name: "accepts a BOM-prefixed frontmatter opener",
      doc: Text.of(["\uFEFF---", "title: x", "---", "", "# Heading"]),
      raw: undefined,
      expected: { line: 5 } as const,
    },
    {
      name: "defaults to offset zero for notes without frontmatter",
      doc: Text.of(["# Heading"]),
      raw: undefined,
      expected: { line: 1 } as const,
    },
    {
      name: "keeps a body caret unchanged",
      doc: Text.of(["---", "title: x", "---", "", "# Heading"]),
      raw: {
        type: "markdown",
        selection: { anchor: 22, head: 24 },
      },
      expected: { anchor: 22, head: 24 },
    },
    {
      name: "keeps a frontmatter caret in source mode",
      doc: Text.of(["---", "title: x", "---", "", "# Heading"]),
      raw: {
        type: "markdown",
        selection: { anchor: 0, head: 2 },
        sourceMode: true,
      },
      expected: { anchor: 0, head: 2 },
    },
  ])("$name", ({ doc, raw, expected }) => {
    const resolved = resolveOpenViewState(doc, raw, undefined);
    const selection =
      "line" in expected
        ? (() => {
            const pos = doc.line(expected.line!).from;
            return { anchor: pos, head: pos };
          })()
        : expected;
    expect(resolved.record.selection).toEqual(selection);
  });

  it.each([
    {
      name: "preserves valid folds when the line count matches",
      raw: {
        type: "markdown",
        folds: { lines: 3, folds: [{ from: 1, to: 2 }] },
      },
      expected: { lines: 3, folds: [{ from: 1, to: 2 }] },
    },
    {
      name: "discards folds when the line count changed",
      raw: {
        type: "markdown",
        folds: { lines: 10, folds: [{ from: 1, to: 2 }] },
      },
      expected: undefined,
    },
    {
      name: "filters out-of-range and inverted fold ranges",
      raw: {
        type: "markdown",
        folds: {
          lines: 3,
          folds: [
            { from: 0, to: 2 },
            { from: 1, to: 4 },
            { from: 3, to: 2 },
            { from: 2, to: 3 },
          ],
        },
      },
      expected: { lines: 3, folds: [{ from: 2, to: 3 }] },
    },
    {
      name: "drops folds when no range survives validation",
      raw: {
        type: "markdown",
        folds: { lines: 3, folds: [{ from: 0, to: 2 }] },
      },
      expected: undefined,
    },
    {
      name: "ignores fold metadata with an empty range list",
      raw: { type: "markdown", folds: { lines: 3, folds: [] } },
      expected: undefined,
    },
    {
      name: "ignores fold metadata with a non-array range list",
      raw: { type: "markdown", folds: { lines: 3, folds: "bad" } },
      expected: undefined,
    },
  ])("$name", ({ raw, expected }) => {
    const resolved = resolveOpenViewState(
      Text.of(["line 1", "line 2", "line 3"]),
      raw,
      undefined,
    );
    expect(resolved.folds).toEqual(expected);
    expect(resolved.record.folds).toEqual(expected);
  });

  it.each([
    {
      name: "restores collapsed properties",
      propertiesCollapsed: true,
      expected: true,
    },
    {
      name: "defaults properties to expanded",
      propertiesCollapsed: undefined,
      expected: false,
    },
    {
      name: "treats non-boolean properties collapse as expanded",
      propertiesCollapsed: "yes",
      expected: false,
    },
  ])("$name", ({ propertiesCollapsed, expected }) => {
    const resolved = resolveOpenViewState(
      Text.of(["x"]),
      { type: "markdown", propertiesCollapsed },
      undefined,
    );
    expect(resolved.propertiesCollapsed).toBe(expected);
    expect(resolved.record.propertiesCollapsed).toBe(expected);
  });

  it.each([
    {
      name: "defaults mode to edit and sourceMode false",
      raw: { type: "markdown" },
      mode: "edit",
      sourceMode: false,
    },
    {
      name: "reads reading mode",
      raw: { type: "markdown", mode: "reading" },
      mode: "reading",
      sourceMode: false,
    },
    {
      name: "maps unknown modes to edit",
      raw: { type: "markdown", mode: "split" },
      mode: "edit",
      sourceMode: false,
    },
    {
      name: "reads sourceMode flag",
      raw: { type: "markdown", mode: "reading", sourceMode: true },
      mode: "reading",
      sourceMode: true,
    },
  ])("$name", ({ raw, mode, sourceMode }) => {
    const resolved = resolveOpenViewState(frontmatterDoc, raw, undefined);
    expect(resolved.record.mode).toBe(mode);
    expect(resolved.record.sourceMode).toBe(sourceMode);
  });

  it("returns defaults and skips scroll restore when no state is saved", () => {
    const resolved = resolveOpenViewState(frontmatterDoc, undefined, undefined);

    expect(resolved.origin).toBe("none");
    expect(resolved.record.selection).toEqual({ anchor: body, head: body });
    expect(resolved.record.scroll).toEqual({
      top: 0,
      anchorLine: 1,
      anchorOffset: 0,
    });
    expect(resolved.record.folds).toBeUndefined();
    expect(resolved.record.propertiesCollapsed).toBe(false);
    expect(resolved.record.mode).toBe("edit");
    expect(resolved.record.sourceMode).toBe(false);
    expect(resolved.folds).toBeUndefined();
    expect(resolved.propertiesCollapsed).toBe(false);
    expect(resolved.needsScrollRestore).toBe(false);
  });

  it.each([
    {
      name: "no saved state",
      tab: undefined,
      disk: undefined,
      expected: false,
    },
    {
      name: "saved state without scroll",
      tab: { type: "markdown", selection: { anchor: 1, head: 1 } },
      disk: undefined,
      expected: false,
    },
    {
      name: "saved default scroll",
      tab: {
        type: "markdown",
        scroll: { top: 0, anchorLine: 1, anchorOffset: 0 },
      },
      disk: undefined,
      expected: false,
    },
    {
      name: "negative scroll clamped to default",
      tab: {
        type: "markdown",
        scroll: { top: -10, anchorLine: -1, anchorOffset: -1 },
      },
      disk: undefined,
      expected: false,
    },
    {
      name: "saved pixel scroll",
      tab: {
        type: "markdown",
        scroll: { top: 12, anchorLine: 1, anchorOffset: 0 },
      },
      disk: undefined,
      expected: true,
    },
    {
      name: "saved line anchor",
      tab: {
        type: "markdown",
        scroll: { top: 0, anchorLine: 3, anchorOffset: 0 },
      },
      disk: undefined,
      expected: true,
    },
    {
      name: "saved anchor offset",
      tab: {
        type: "markdown",
        scroll: { top: 0, anchorLine: 1, anchorOffset: 5 },
      },
      disk: undefined,
      expected: true,
    },
    {
      name: "disk scroll offset",
      tab: undefined,
      disk: {
        type: "markdown",
        scroll: { top: 25, anchorLine: 2, anchorOffset: 0 },
      },
      expected: true,
    },
  ])("needsScrollRestore: $name", ({ tab, disk, expected }) => {
    const resolved = resolveOpenViewState(frontmatterDoc, tab, disk);
    expect(resolved.needsScrollRestore).toBe(expected);
  });
});

describe("EditorScrollRestorer", () => {
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function makeScrollView(docLines = ["one", "two", "three", "four"]) {
    const doc = Text.of(docLines);
    const scroll = { top: 0, writes: 0 };
    const lineBlockAt = vi.fn((_pos: number) => ({ top: 0 }));
    const view = {
      state: { doc },
      scrollDOM: {
        get scrollTop() {
          return scroll.top;
        },
        set scrollTop(next: number) {
          scroll.writes += 1;
          scroll.top = next;
        },
      },
      lineBlockAt,
    } as unknown as EditorView;
    return { view, scroll, lineBlockAt };
  }

  it("skips DOM writes for a fresh zero restore and redundant tops", () => {
    const { view, scroll } = makeScrollView();
    const restorer = new EditorScrollRestorer(view);

    restorer.restoreTop(0);
    expect(scroll.writes).toBe(0);

    restorer.restoreTop(120);
    expect(scroll.top).toBe(120);
    expect(scroll.writes).toBe(1);

    restorer.restoreTop(120);
    expect(scroll.writes).toBe(1);

    restorer.observeCapture(40);
    restorer.restoreTop(40);
    expect(scroll.writes).toBe(1);
  });

  it("skips scroll work for a default scroll position on a fresh view", () => {
    const { view, scroll } = makeScrollView();
    const restorer = new EditorScrollRestorer(view);

    restorer.restore({ top: 0, anchorLine: 1, anchorOffset: 0 });

    expect(scroll.writes).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it("restores pixel top and re-anchors when the frame drifts past 24px", () => {
    const { view, scroll, lineBlockAt } = makeScrollView();
    lineBlockAt.mockReturnValue({ top: 40 });
    const restorer = new EditorScrollRestorer(view);

    restorer.restore({ top: 100, anchorLine: 3, anchorOffset: 0 });
    expect(scroll.top).toBe(100);
    expect(frames).toHaveLength(1);

    frames[0]!(0);

    expect(lineBlockAt).toHaveBeenCalledWith(view.state.doc.line(3).from);
    expect(scroll.top).toBe(40);
  });

  it("keeps the pixel top when the anchor drift is within tolerance", () => {
    const { view, scroll, lineBlockAt } = makeScrollView();
    lineBlockAt.mockReturnValue({ top: 90 });
    const restorer = new EditorScrollRestorer(view);

    restorer.restore({ top: 100, anchorLine: 3, anchorOffset: 0 });
    frames[0]!(0);

    expect(scroll.top).toBe(100);
    expect(scroll.writes).toBe(1);
  });

  it("cancels a pending anchor verification", () => {
    const { view, scroll, lineBlockAt } = makeScrollView();
    lineBlockAt.mockReturnValue({ top: 0 });
    const restorer = new EditorScrollRestorer(view);

    restorer.restore({ top: 100, anchorLine: 3, anchorOffset: 0 });
    expect(frames).toHaveLength(1);

    restorer.cancel();
    frames[0]!(0);

    expect(lineBlockAt).not.toHaveBeenCalled();
    expect(scroll.top).toBe(100);
  });

  it("makes an older pending restore stale when another restore replaces it", () => {
    const { view, scroll, lineBlockAt } = makeScrollView();
    lineBlockAt.mockReturnValue({ top: 0 });
    const restorer = new EditorScrollRestorer(view);

    restorer.restore({ top: 100, anchorLine: 3, anchorOffset: 0 });
    restorer.restore({ top: 0, anchorLine: 1, anchorOffset: 0 });
    frames[0]!(0);

    expect(lineBlockAt).not.toHaveBeenCalled();
    expect(scroll.top).toBe(0);
  });

  it("cancels a pending restore when restoring a plain scroll top", () => {
    const { view, scroll, lineBlockAt } = makeScrollView();
    lineBlockAt.mockReturnValue({ top: 0 });
    const restorer = new EditorScrollRestorer(view);

    restorer.restore({ top: 100, anchorLine: 3, anchorOffset: 0 });
    restorer.restoreTop(20);
    frames[0]!(0);

    expect(lineBlockAt).not.toHaveBeenCalled();
    expect(scroll.top).toBe(20);
  });
});
