import { afterEach, describe, expect, it } from "vitest";
import { undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  dispatchKeyEvent,
} from "../_helpers/keymap-harness";

afterEach(destroyKeymapEditor);

/** Counts `view.dispatch` calls so a command cannot emit a stray transaction. */
function countDispatches(view: EditorView): () => number {
  let count = 0;
  const dispatch = view.dispatch.bind(view);
  view.dispatch = (...specs) => {
    count += 1;
    dispatch(...specs);
  };
  return () => count;
}

describe("Enter before an auto-inserted closing run", () => {
  it("ends the line after a stranded ==", () => {
    const { view } = buildKeymapEditor("==word==", 6);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("==word==\n");
    expect(view.state.selection.main.head).toBe(9);
  });

  it("ends the line after a stranded **", () => {
    const { view } = buildKeymapEditor("**bold**", 6);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("**bold**\n");
  });

  it("ends the line after a stranded ]]", () => {
    const { view } = buildKeymapEditor("[[word]]", 6);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("[[word]]\n");
  });

  it("continues a list item", () => {
    const { view } = buildKeymapEditor("- ==word==", 8);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("- ==word==\n- ");
  });

  it("continues a custom task before its closing run", () => {
    const { view } = buildKeymapEditor("- [/] ==word==", 12);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [/] ==word==\n- [ ] ");
  });

  it("continues an ordered task before its closing run", () => {
    const { view } = buildKeymapEditor("1. [ ] ==word==", 13);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("1. [ ] ==word==\n2. [ ] ");
  });

  it("continues an ordered custom task before its closing run", () => {
    const { view } = buildKeymapEditor("1. [/] ==word==", 13);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("1. [/] ==word==\n2. [ ] ");
  });

  it("continues a blockquote", () => {
    const { view } = buildKeymapEditor("> ==word==", 8);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("> ==word==\n> ");
  });

  it("leaves the closer when text follows it", () => {
    const { view } = buildKeymapEditor("==word== tail", 6);
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("==word\n== tail");
  });

  it("leaves a single = inside the run alone", () => {
    const { view } = buildKeymapEditor("==word==", 7);
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("==word=\n=");
  });

  it("leaves a table row to cell navigation", () => {
    const doc = ["| a | b |", "|---|---|", "| x | ==word=="].join("\n");
    const { view } = buildKeymapEditor(doc, doc.length - 2);
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe(`${doc}\n|  |`);
  });

  it("declines a non-empty selection", () => {
    const { view } = buildKeymapEditor("hello\nworld", { anchor: 0, head: 5 });
    dispatchKeyEvent(view, "Enter");
    expect(view.state.doc.toString()).toBe("\n\nworld");
  });

  it("continues a list item in a single transaction", () => {
    const { view } = buildKeymapEditor("- ==word==", 8);
    const dispatches = countDispatches(view);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(dispatches()).toBe(1);
  });

  it("inserts a plain paragraph newline in a single transaction", () => {
    const { view } = buildKeymapEditor("==word==", 6);
    const dispatches = countDispatches(view);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(dispatches()).toBe(1);
  });

  it("undoes the newline in one step", () => {
    const { view } = buildKeymapEditor("==word==", 6);
    dispatchKeyEvent(view, "Enter");
    undo(view);
    expect(view.state.doc.toString()).toBe("==word==");
  });
});
