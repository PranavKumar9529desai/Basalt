import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { createBasaltGrammar } from "../../src/syntax/registry";
import {
  insertCallout,
  insertCodeBlock,
  insertFootnote,
  insertHorizontalRule,
  insertMathBlock,
  insertTable,
} from "../../src/input/insert";

// jsdom lacks Range layout; CodeMirror's measure pass calls getClientRects.
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

function createEditor(doc: string, pos = doc.length): EditorView {
  const state = EditorState.create({
    doc,
    selection: { anchor: pos },
    extensions: [
      markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
    ],
  });
  return new EditorView({ state });
}

describe("insert blocks", () => {
  it("separates a block from a paragraph with a blank line", () => {
    const view = createEditor("text");
    insertHorizontalRule(view);
    expect(view.state.doc.toString()).toBe("text\n\n---");
  });

  it("reuses the current empty line", () => {
    const view = createEditor("");
    insertTable(view);
    expect(view.state.doc.toString()).toBe("|  |  |\n| --- | --- |\n|  |  |");
  });

  it("puts the caret inside the inserted construct", () => {
    const callout = createEditor("");
    insertCallout(callout);
    expect(callout.state.sliceDoc(0, callout.state.selection.main.head)).toBe(
      "> [!note]\n> ",
    );

    const code = createEditor("");
    insertCodeBlock(code);
    expect(code.state.doc.toString()).toBe("```\n\n```");
    expect(code.state.selection.main.head).toBe(4);

    const math = createEditor("");
    insertMathBlock(math);
    expect(math.state.doc.toString()).toBe("$$\n\n$$");
    expect(math.state.selection.main.head).toBe(3);
  });

  it("numbers footnotes and appends their definitions", () => {
    const view = createEditor("one two", 3);
    insertFootnote(view);
    expect(view.state.doc.toString()).toBe("one[^1] two\n\n[^1]: ");

    const second = createEditor(view.state.doc.toString(), 3);
    insertFootnote(second);
    expect(second.state.doc.toString()).toBe(
      "one[^2][^1] two\n\n[^1]: \n\n[^2]: ",
    );
    expect(second.state.selection.main.head).toBe(
      second.state.doc.toString().length,
    );
  });
});
