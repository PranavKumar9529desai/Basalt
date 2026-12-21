import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import {
  blockTypeOfLine,
  setBody,
  setHeading,
  toggleBulletList,
  toggleNumberedList,
  toggleQuote,
  toggleTaskList,
} from "../../src/input/formatting-block";

function createEditor(doc: string, from = 0, to = from): EditorView {
  const state = EditorState.create({
    doc,
    selection: { anchor: from, head: to },
  });
  return new EditorView({ state });
}

function selectAll(doc: string): EditorView {
  return createEditor(doc, 0, doc.length);
}

function text(view: EditorView): string {
  return view.state.doc.toString();
}

describe("blockTypeOfLine with the canonical list model", () => {
  it("sees list markers through a quote prefix", () => {
    expect(blockTypeOfLine("> - a")).toEqual({ kind: "bullet-list" });
    expect(blockTypeOfLine("> 1. a")).toEqual({ kind: "numbered-list" });
    expect(blockTypeOfLine("> - [ ] a")).toEqual({ kind: "task-list" });
  });

  it("keeps a bare quote classified as quote", () => {
    expect(blockTypeOfLine("> quoted")).toEqual({ kind: "quote" });
    expect(blockTypeOfLine("> # heading")).toEqual({ kind: "quote" });
    expect(blockTypeOfLine("> > nested")).toEqual({ kind: "quote" });
  });

  it("recognises + bullets, 1) markers and custom task statuses", () => {
    expect(blockTypeOfLine("+ a")).toEqual({ kind: "bullet-list" });
    expect(blockTypeOfLine("1) a")).toEqual({ kind: "numbered-list" });
    for (const char of ["/", "?", "-"]) {
      expect(blockTypeOfLine(`- [${char}] a`)).toEqual({ kind: "task-list" });
    }
  });

  it("does not treat a thematic break as a list", () => {
    expect(blockTypeOfLine("---")).toEqual({ kind: "paragraph" });
  });
});

describe("toggleQuote", () => {
  it("quotes only the unquoted lines of a mixed selection", () => {
    const view = selectAll("> one\ntwo");
    expect(toggleQuote(view)).toBe(true);
    expect(text(view)).toBe("> one\n> two");
  });

  it("never double-quotes an already quoted line", () => {
    const view = selectAll("> > nested\nplain");
    expect(toggleQuote(view)).toBe(true);
    expect(text(view)).toBe("> > nested\n> plain");
  });

  it("strips one quote level when every non-empty line is quoted", () => {
    const view = selectAll("> one\n> > two");
    expect(toggleQuote(view)).toBe(true);
    expect(text(view)).toBe("one\n> two");
  });

  it("leaves blank lines alone in a mixed selection", () => {
    const view = selectAll("> one\n\ntwo");
    expect(toggleQuote(view)).toBe(true);
    expect(text(view)).toBe("> one\n\n> two");
  });

  it("starts a quote on an empty line and removes it again", () => {
    const view = createEditor("");
    expect(toggleQuote(view)).toBe(true);
    expect(text(view)).toBe("> ");
    expect(toggleQuote(view)).toBe(true);
    expect(text(view)).toBe("");
  });
});

describe("toggleNumberedList", () => {
  it("skips blank lines without consuming a number", () => {
    const view = selectAll("a\n\nb");
    expect(toggleNumberedList(view)).toBe(true);
    expect(text(view)).toBe("1. a\n\n2. b");
  });

  it("numbers quoted lines after their quote prefix", () => {
    const view = selectAll("> a\nb");
    expect(toggleNumberedList(view)).toBe(true);
    expect(text(view)).toBe("> 1. a\n2. b");
  });

  it("removes an existing ordered marker", () => {
    const view = createEditor("2) item");
    expect(toggleNumberedList(view)).toBe(true);
    expect(text(view)).toBe("item");
  });

  it("removes an ordered task marker and its checkbox", () => {
    const view = createEditor("1. [ ] task");
    expect(toggleNumberedList(view)).toBe(true);
    expect(text(view)).toBe("task");
  });
});

describe("ordered tasks through the canonical list model", () => {
  it("turns an ordered task into a bullet without the checkbox", () => {
    const view = createEditor("1. [ ] task");
    expect(toggleBulletList(view)).toBe(true);
    expect(text(view)).toBe("- task");
  });

  it("strips an ordered task to its body", () => {
    const view = createEditor("1. [ ] task");
    expect(setBody(view)).toBe(true);
    expect(text(view)).toBe("task");
  });

  it("sets a heading over an ordered task", () => {
    const view = createEditor("1) [x] task");
    expect(setHeading(view, 2)).toBe(true);
    expect(text(view)).toBe("## task");
  });
});

describe("list toggles through quotes and non-dash markers", () => {
  it("toggles a quoted bullet off and on", () => {
    const view = createEditor("> - a");
    expect(toggleBulletList(view)).toBe(true);
    expect(text(view)).toBe("> a");
    expect(toggleBulletList(view)).toBe(true);
    expect(text(view)).toBe("> - a");
  });

  it("converts a quoted 1) item to a bullet", () => {
    const view = createEditor("> 1) a");
    expect(toggleBulletList(view)).toBe(true);
    expect(text(view)).toBe("> - a");
  });

  it("toggles a quoted task back to its list marker", () => {
    const view = createEditor("> - [x] a");
    expect(toggleTaskList(view)).toBe(true);
    expect(text(view)).toBe("> - a");
  });

  it("adds a task to a + bullet", () => {
    const view = createEditor("+ a");
    expect(toggleTaskList(view)).toBe(true);
    expect(text(view)).toBe("- [ ] a");
  });

  it("toggles a task with a custom status", () => {
    const view = createEditor("- [?] a");
    expect(toggleTaskList(view)).toBe(true);
    expect(text(view)).toBe("- a");
  });

  it("turns a + bullet into a plain paragraph", () => {
    const view = createEditor("+ a");
    expect(toggleBulletList(view)).toBe(true);
    expect(text(view)).toBe("a");
  });
});
