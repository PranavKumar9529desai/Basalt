import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { history, undo } from "@codemirror/commands";
import { delimiterEngineExtension } from "../../src/input/delimiter-engine";
import { markdownPairDeletionKeymap } from "../../src/input/markdown-pair-deletion";
import {
  parseTableSource,
  serializeTableSource,
} from "../../src/tables/model";
import { simulateInput, typeInput } from "../_helpers/input-handler";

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
  selection: { anchor: number; head?: number } | EditorSelection = {
    anchor: 0,
  },
): EditorView {
  const sel =
    selection instanceof EditorSelection
      ? selection
      : EditorSelection.single(
          selection.anchor,
          selection.head ?? selection.anchor,
        );

  const state = EditorState.create({
    doc,
    selection: sel,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      history(),
      markdown({ base: markdownLanguage }),
      delimiterEngineExtension,
      keymap.of([...markdownPairDeletionKeymap]),
    ],
  });
  return new EditorView({ state });
}

describe("highlight pairing", () => {
  it("pairs == on the second stroke, never on the first", () => {
    const view = createTestEditor("", { anchor: 0 });
    expect(simulateInput(view, "=")).toBe(false);
    view.dispatch({
      changes: { from: 0, insert: "=" },
      selection: { anchor: 1 },
      userEvent: "input.type",
    });
    expect(simulateInput(view, "=")).toBe(true);
    expect(view.state.doc.toString()).toBe("====");
    expect(view.state.selection.main.head).toBe(2);
    view.destroy();
  });

  it("does not pair the == that closes an unclosed highlight", () => {
    const doc = "==text=";
    const view = createTestEditor(doc, { anchor: doc.length });
    // Second stroke of the closing pair: one opener precedes it.
    expect(simulateInput(view, "=")).toBe(false);
    view.destroy();
  });

  it("does not pair the closer written on its own line", () => {
    // The first stroke already landed; the second reaches the parity check
    // (with one `=` the line is briefly a setext underline — ADR-103).
    const doc = "==text\n=";
    const view = createTestEditor(doc, { anchor: doc.length });
    ensureSyntaxTree(view.state, doc.length);
    // The pair starts a fresh line, but it closes the opener on the line above.
    expect(simulateInput(view, "=")).toBe(false);
    view.destroy();
  });

  it("leaves == alone inside a code fence", () => {
    const doc = "```\n=\n```";
    const view = createTestEditor(doc, { anchor: 5 });
    ensureSyntaxTree(view.state, doc.length);
    expect(simulateInput(view, "=")).toBe(false);
    view.destroy();
  });

  it("skips over an existing == pair", () => {
    const doc = "==text==";
    const view = createTestEditor(doc, { anchor: 6 });
    expect(simulateInput(view, "=")).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.state.selection.main.head).toBe(8);
    view.destroy();
  });
});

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
      expect(view.state.doc.toString()).toBe(
        "```\nconst a = 1;\nconst b = 2;\n```",
      );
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

    it("leaves ~ to the default insert (no pair)", () => {
      const view = createTestEditor("", { anchor: 0 });
      expect(simulateInput(view, "~")).toBe(false);
      expect(view.state.doc.toString()).toBe("");
    });

    it("leaves = to the default insert (no pair)", () => {
      const view = createTestEditor("", { anchor: 0 });
      expect(simulateInput(view, "=")).toBe(false);
      expect(view.state.doc.toString()).toBe("");
    });

    it("leaves $ to the default insert (no pair)", () => {
      const view = createTestEditor("", { anchor: 0 });
      expect(simulateInput(view, "$")).toBe(false);
      expect(view.state.doc.toString()).toBe("");
    });

    it("leaves a newline to the default insert inside a fence", () => {
      const view = createTestEditor("```\n\n```", { anchor: 4 });
      expect(simulateInput(view, "\n")).toBe(false);
    });

    it("completes a fenced block from the backtick pair plus one stroke", () => {
      // Two strokes leave `` with the cursor after it (pair, then skip-over);
      // the third stroke is what the user expects to open a fence.
      const view = createTestEditor("``", { anchor: 2 });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("```\n\n```");
      expect(view.state.selection.main.head).toBe(4);
    });

    it("does not turn a mid-line backtick pair into a fence", () => {
      // Mid-line keeps the ordinary pair behaviour; only a line that holds the
      // pair alone may become a fence.
      const view = createTestEditor("text ``", { anchor: 7 });
      simulateInput(view, "`");
      expect(view.state.doc.toString()).toBe("text ````");
      expect(view.state.doc.toString()).not.toContain("\n");
    });

    it("completes a fence inside a three-space indent", () => {
      const view = createTestEditor("   ``", { anchor: 5 });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("   ```\n\n   ```");
      expect(view.state.selection.main.head).toBe(7);
    });

    it("completes a fence when trailing spaces follow the pair", () => {
      const view = createTestEditor("``  ", { anchor: 2 });
      const handled = simulateInput(view, "`");
      expect(handled).toBe(true);
      expect(view.state.doc.toString()).toBe("```\n\n```");
    });

    it("skips over a closing double underscore", () => {
      const view = createTestEditor("__bold__", { anchor: 6 });
      const handled = simulateInput(view, "_");
      expect(handled).toBe(true);
      expect(view.state.selection.main.head).toBe(8);
      expect(view.state.doc.toString()).toBe("__bold__");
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

  describe("fullwidth bracket normalization", () => {
    it("turns a composed 【【 into [[ as one undoable edit", () => {
      const view = createTestEditor("");
      expect(simulateInput(view, "【【")).toBe(true);
      expect(view.state.doc.toString()).toBe("[[");
      expect(view.state.selection.main.head).toBe(2);
      undo(view);
      expect(view.state.doc.toString()).toBe("");
    });

    it("turns 】】 into ]] and ！【【 into ![[", () => {
      const closes = createTestEditor("");
      expect(simulateInput(closes, "】】")).toBe(true);
      expect(closes.state.doc.toString()).toBe("]]");

      const embed = createTestEditor("");
      expect(simulateInput(embed, "！【【")).toBe(true);
      expect(embed.state.doc.toString()).toBe("![[");
      expect(embed.state.selection.main.head).toBe(3);
    });

    it("completes a sequence across strokes and rewrites it in one edit", () => {
      const view = createTestEditor("");
      expect(typeInput(view, "！")).toBe(false);
      expect(typeInput(view, "【")).toBe(false);
      expect(view.state.doc.toString()).toBe("！【");
      expect(typeInput(view, "【")).toBe(true);
      expect(view.state.doc.toString()).toBe("![[");
      expect(view.state.selection.main.head).toBe(3);
    });

    it("declines during IME composition", () => {
      const view = createTestEditor("");
      view.contentDOM.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      expect(simulateInput(view, "【【")).toBe(false);
      view.contentDOM.dispatchEvent(
        new CompositionEvent("compositionend", { bubbles: true }),
      );
      expect(view.state.doc.toString()).toBe("");
    });
  });

  describe("table write-back", () => {
    it("keeps \\| escaping for an aliased link in a cell", () => {
      const model = parseTableSource("| [[Note\\|Alias]] |\n| --- |");
      expect(model).not.toBeNull();
      expect(serializeTableSource(model!)).toContain("[[Note\\|Alias]]");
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
