import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  caretOutsideCheckbox,
  freshTaskLineAt,
} from "../../src/input/task-fresh";

function stateAt(doc: string, pos: number) {
  const state = EditorState.create({
    doc,
    selection: { anchor: pos },
    extensions: [markdown({ base: markdownLanguage })],
  });
  ensureSyntaxTree(state, doc.length);
  return state;
}

describe("freshTaskLineAt", () => {
  it("requires the caret after the closing bracket", () => {
    const doc = "- [ ]";
    // 0..4 are before or inside the checkbox; 5 is the description position.
    for (const pos of [0, 1, 2, 3, 4]) {
      expect(freshTaskLineAt(stateAt(doc, pos))).toBeNull();
    }
    expect(freshTaskLineAt(stateAt(doc, 5))).toBe(1);
  });

  it("accepts the description position after trailing whitespace", () => {
    expect(freshTaskLineAt(stateAt("- [ ]  ", 7))).toBe(1);
  });

  it("ignores a fresh checkbox inside a code fence", () => {
    const doc = "```\n- [ ]\n```";
    expect(freshTaskLineAt(stateAt(doc, doc.indexOf("- [ ]") + 5))).toBeNull();
  });
});

describe("caretOutsideCheckbox", () => {
  it("is false inside the checkbox and true after it", () => {
    const doc = "1. [x] do";
    expect(caretOutsideCheckbox(stateAt(doc, 3), 3)).toBe(false); // `[x]`
    expect(caretOutsideCheckbox(stateAt(doc, 6), 6)).toBe(true); // after `]`
  });

  it("is false on a line without a checkbox", () => {
    expect(caretOutsideCheckbox(stateAt("plain text", 5), 5)).toBe(false);
  });
});
