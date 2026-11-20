import { describe, expect, it } from "vitest";
import { EditorState, Text } from "@codemirror/state";
import { codeFolding } from "@codemirror/language";
import {
  EditorViewStateAdapter,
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
