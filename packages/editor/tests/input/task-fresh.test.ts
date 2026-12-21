import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  caretOutsideCheckbox,
  taskLineAt,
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

describe("taskLineAt", () => {
  it("requires the caret after the closing bracket", () => {
    const doc = "- [ ]";
    // 0..4 are before or inside the checkbox; 5 is the description position.
    for (const pos of [0, 1, 2, 3, 4]) {
      expect(taskLineAt(stateAt(doc, pos))).toBeNull();
    }
    expect(taskLineAt(stateAt(doc, 5))).toBe(1);
  });

  it("accepts the description position after trailing whitespace", () => {
    expect(taskLineAt(stateAt("- [ ]  ", 7))).toBe(1);
  });

  it("stays a candidate once the description is typed", () => {
    expect(taskLineAt(stateAt("- [ ] new task", 14))).toBe(1);
  });

  it("ignores a fresh checkbox inside a code fence", () => {
    const doc = "```\n- [ ]\n```";
    expect(taskLineAt(stateAt(doc, doc.indexOf("- [ ]") + 5))).toBeNull();
  });

  it.each([
    ["+ [ ] task", "plus bullet"],
    ["1) [ ] task", "paren ordered marker"],
    ["-\t[ ] task", "tab after the marker"],
    ["-   [ ] task", "several spaces after the marker"],
    ["> - [ ] task", "quoted task"],
    ["- [/] task", "custom in-progress status"],
    ["- [?] task", "custom on-hold status"],
    ["- [-] task", "custom cancelled status"],
  ])("recognises %j (%s)", (doc) => {
    expect(taskLineAt(stateAt(doc, doc.length))).toBe(1);
  });

  it("uses the quoted checkbox offsets", () => {
    const doc = "> - [ ] task";
    // `[` at 4, `]` at 6: inside up to the bracket, description after it.
    expect(caretOutsideCheckbox(stateAt(doc, 6), 6)).toBe(false);
    expect(caretOutsideCheckbox(stateAt(doc, 7), 7)).toBe(true);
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
