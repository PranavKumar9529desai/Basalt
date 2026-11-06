import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { delimiterEngineExtension } from "../../src/input/delimiter-engine";
import { markdownPairDeletionKeymap } from "../../src/input/markdown-pair-deletion";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () =>
    ({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => {},
    }) as unknown as DOMRect;
}

function createTestEditor(
  doc: string,
  selection: { anchor: number; head?: number } | EditorSelection = { anchor: 0 },
): EditorView {
  const sel =
    selection instanceof EditorSelection
      ? selection
      : EditorSelection.single(selection.anchor, selection.head ?? selection.anchor);

  const state = EditorState.create({
    doc,
    selection: sel,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      markdown({ base: markdownLanguage }),
      delimiterEngineExtension,
      keymap.of([...markdownPairDeletionKeymap]),
    ],
  });
  return new EditorView({ state });
}

function simulateInput(view: EditorView, text: string): boolean {
  for (const handler of view.state.facet(EditorView.inputHandler)) {
    const sel = view.state.selection.main;
    const handled = handler(view, sel.from, sel.to, text, () => {
      throw new Error("Default insert called");
    });
    if (handled) return true;
  }
  return false;
}

describe("delimiterEngineExtension", () => {
  describe("Selection wrapping", () => {
    it("wraps selection with double quotes", () => {
      const view = createTestEditor("hello world", { anchor: 0, head: 5 });
      const handled = simulateInput(view, '"');
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe('"hello" world');
      expect(view.state.selection.main.from).toBe(1);
      expect(view.state.selection.main.to).toBe(6);
    });

    it("wraps selection with single quotes", () => {
      const view = createTestEditor("hello world", { anchor: 0, head: 5 });
      const handled = simulateInput(view, "'");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("'hello' world");
      expect(view.state.selection.main.from).toBe(1);
      expect(view.state.selection.main.to).toBe(6);
    });

    it("wraps selection with backticks", () => {
      const view = createTestEditor("hello world", { anchor: 0, head: 5 });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("`hello` world");
    });

    it("wraps multi-line selection in a code fence with triple backticks", () => {
      const text = "const a = 1;\nconst b = 2;";
      const view = createTestEditor(text, { anchor: 0, head: text.length });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("```\nconst a = 1;\nconst b = 2;\n```");
    });

    it("wraps selection with asterisks and trims whitespace", () => {
      const view = createTestEditor("  hello  world", { anchor: 0, head: 7 }); // "  hello"
      const handled = simulateInput(view, "*");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("  *hello*  world");
    });

    it("wraps selection with underscores", () => {
      const view = createTestEditor("hello world", { anchor: 0, head: 5 });
      const handled = simulateInput(view, "_");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("_hello_ world");
    });

    it("wraps selection with tildes (strikethrough ~ -> ~~~~)", () => {
      const view = createTestEditor("hello world", { anchor: 0, head: 5 });
      const handled = simulateInput(view, "~");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("~~hello~~ world");
      expect(view.state.selection.main.from).toBe(2);
      expect(view.state.selection.main.to).toBe(7);
    });

    it("wraps selection with equals (highlight = -> ===)", () => {
      const view = createTestEditor("hello world", { anchor: 0, head: 5 });
      const handled = simulateInput(view, "=");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("==hello== world");
    });

    it("wraps selection with brackets () and {}", () => {
      const view1 = createTestEditor("hello world", { anchor: 0, head: 5 });
      simulateInput(view1, "(");
      expect(view1.state.doc.toString()).toBe("(hello) world");

      const view2 = createTestEditor("hello world", { anchor: 0, head: 5 });
      simulateInput(view2, "{");
      expect(view2.state.doc.toString()).toBe("{hello} world");
    });

    it("compounds wikilinks: typing '[' on '[Note]' upgrades to '[[Note]]'", () => {
      const view = createTestEditor("[My Note]", { anchor: 0, head: 9 });
      const handled = simulateInput(view, "[");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("[[My Note]]");
    });

    it("compounds wikilinks: typing '[' on selection inside brackets upgrades to '[[Note]]'", () => {
      const view = createTestEditor("[My Note]", { anchor: 1, head: 8 });
      const handled = simulateInput(view, "[");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("[[My Note]]");
    });

    it("wraps multiple cursors atomically", () => {
      const doc = "alpha beta gamma";
      const sel = EditorSelection.create([
        EditorSelection.range(0, 5),
        EditorSelection.range(6, 10),
      ]);
      const view = createTestEditor(doc, sel);

      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("`alpha` `beta` gamma");
    });
  });

  describe("Empty cursor auto-pairing & skip-over", () => {
    it("auto-pairs backtick to `` with cursor inside", () => {
      const view = createTestEditor("", { anchor: 0 });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("``");
      expect(view.state.selection.main.head).toBe(1);
    });

    it("auto-pairs ~ to ~~~~ with cursor inside", () => {
      const view = createTestEditor("", { anchor: 0 });
      const handled = simulateInput(view, "~");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("~~~~");
      expect(view.state.selection.main.head).toBe(2);
    });

    it("auto-pairs = to ==== with cursor inside", () => {
      const view = createTestEditor("", { anchor: 0 });
      const handled = simulateInput(view, "=");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("====");
      expect(view.state.selection.main.head).toBe(2);
    });

    it("upgrades * to ** when typing inside *|* (bold typing without skip-over lockout)", () => {
      const view = createTestEditor("**", { anchor: 1 });
      const handled = simulateInput(view, "*");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("****");
      expect(view.state.selection.main.head).toBe(2);
    });

    it("upgrades [ to [[ when typing inside [|]", () => {
      const view = createTestEditor("[]", { anchor: 1 });
      const handled = simulateInput(view, "[");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("[[]]");
      expect(view.state.selection.main.head).toBe(2);
    });

    it("skips over closing backtick if cursor is right before it", () => {
      const view = createTestEditor("`foo`", { anchor: 4 });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("`foo`");
      expect(view.state.selection.main.head).toBe(5);
    });
  });

  describe("markdownPairDeletionKeymap", () => {
    it("deletes ** and ** in one Backspace stroke", () => {
      const view = createTestEditor("****", { anchor: 2 });
      const handled = markdownPairDeletionKeymap[0].run!(view);
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("");
    });

    it("deletes ~~ and ~~ in one Backspace stroke", () => {
      const view = createTestEditor("~~~~", { anchor: 2 });
      const handled = markdownPairDeletionKeymap[0].run!(view);
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("");
    });

    it("deletes [[ and ]] in one Backspace stroke", () => {
      const view = createTestEditor("[[]]", { anchor: 2 });
      const handled = markdownPairDeletionKeymap[0].run!(view);
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("");
    });

    it("deletes == and == in one Backspace stroke", () => {
      const view = createTestEditor("====", { anchor: 2 });
      const handled = markdownPairDeletionKeymap[0].run!(view);
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("");
    });
  });
});
