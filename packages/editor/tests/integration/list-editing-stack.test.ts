/**
 * Behavioural probe for the live list-editing stack: the real composed editor
 * extensions (`createEditorExtensionGroups`) with the Basalt listEditingKeymap
 * and listRenumberExtension mounted in place of the stock markdownKeymap.
 *
 * Each case drives a real EditorView through synthetic key events, so a
 * precedence slip between the pair-deletion, outliner, list and default
 * keymaps shows up here even when the unit suites stay green.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  dispatchKeyEvent,
} from "../_helpers/keymap-harness";

afterEach(destroyKeymapEditor);

/** Cursor index just after the first `needle` (plus `offset`). */
function after(doc: string, needle: string, offset = 0): number {
  const index = doc.indexOf(needle);
  if (index < 0) throw new Error(`missing ${JSON.stringify(needle)} in doc`);
  return index + needle.length + offset;
}

describe("keymap precedence", () => {
  it("deletes a markdown pair before the list marker it sits in", () => {
    // Caret between the two `**` runs: pair deletion owns Backspace here.
    const { view } = buildKeymapEditor("- ****", 4);
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("- ");
    expect(view.state.selection.main.head).toBe(2);

    // The marker is now exposed at the text start, so the next Backspace
    // removes it instead of a single space.
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("deletes a whole bullet marker on Backspace right after it", () => {
    const { view } = buildKeymapEditor("- ", 2);
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("deletes a whole task marker on Backspace right after it", () => {
    const { view } = buildKeymapEditor("- [/] ", 6);
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });
});

describe("Enter continuation", () => {
  it("resets a custom task to unchecked", () => {
    const doc = "- [/] a";
    const { view } = buildKeymapEditor(doc, doc.length);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("- [/] a\n- [ ] ");
  });

  it("exits an empty custom task", () => {
    const { view } = buildKeymapEditor("- [/] ", 6);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("continues an ordered task", () => {
    const doc = "1. [ ] a";
    const { view } = buildKeymapEditor(doc, doc.length);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("1. [ ] a\n2. [ ] ");
  });

  it("exits an empty quote", () => {
    const { view } = buildKeymapEditor("> ", 2);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("aligns a Shift+Enter continuation to the content column", () => {
    const doc = "- [ ] a";
    const { view } = buildKeymapEditor(doc, doc.length);
    expect(dispatchKeyEvent(view, "Enter", { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe("- [ ] a\n      ");
    expect(view.state.selection.main.head).toBe(doc.length + 7);
  });
});

describe("Smart Home", () => {
  it("toggles content start and column zero on a task", () => {
    const doc = "- [ ] item";
    const { view } = buildKeymapEditor(doc, doc.length);
    expect(dispatchKeyEvent(view, "Home")).toBe(true);
    expect(view.state.selection.main.head).toBe(6);
    dispatchKeyEvent(view, "Home");
    expect(view.state.selection.main.head).toBe(0);
  });

  it("toggles content start and column zero on a quote", () => {
    const doc = "> text";
    const { view } = buildKeymapEditor(doc, doc.length);
    dispatchKeyEvent(view, "Home");
    expect(view.state.selection.main.head).toBe(2);
    dispatchKeyEvent(view, "Home");
    expect(view.state.selection.main.head).toBe(0);
  });

  it("stays a plain line start inside fenced code", () => {
    const doc = "```\n- item\n```";
    const lineStart = doc.indexOf("- item");
    const { view } = buildKeymapEditor(doc, lineStart + "- item".length);
    dispatchKeyEvent(view, "Home");
    expect(view.state.selection.main.head).toBe(lineStart);
  });
});

describe("Tab / Shift-Tab", () => {
  it("indents with the configured tab size, keeping the caret", () => {
    const { view } = buildKeymapEditor("- item", 4, { tabSize: "4" });
    expect(dispatchKeyEvent(view, "Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe("    - item");
    expect(view.state.selection.main.head).toBe(8);
  });

  it("dedents with the configured indent unit", () => {
    const { view } = buildKeymapEditor("    - item", 8, { tabSize: "4" });
    expect(dispatchKeyEvent(view, "Tab", { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe("- item");
    expect(view.state.selection.main.head).toBe(4);
  });

  it("round-trips a quoted list item", () => {
    const doc = "> - a";
    const { view } = buildKeymapEditor(doc, doc.length);
    expect(dispatchKeyEvent(view, "Tab")).toBe(true);
    expect(view.state.doc.toString()).toBe(">   - a");
    expect(view.state.selection.main.head).toBe(doc.length + 2);
    expect(dispatchKeyEvent(view, "Tab", { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.state.selection.main.head).toBe(doc.length);
  });

  it("renumbers ordered siblings on indent and restores them on dedent", () => {
    const doc = "1. a\n2. b\n3. c";
    const { view } = buildKeymapEditor(doc, after(doc, "2. b"));
    expect(dispatchKeyEvent(view, "Tab")).toBe(true);
    // The nested run keeps its authored start (T6 semantics); the outer
    // sibling closes the gap, 3 -> 2.
    expect(view.state.doc.toString()).toBe("1. a\n  2. b\n2. c");

    expect(dispatchKeyEvent(view, "Tab", { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });
});

describe("Live Preview list widgets", () => {
  it("renders authored ordered markers with their number and delimiter", () => {
    const doc = "5. five\n1) one";
    const { view } = buildKeymapEditor(doc, doc.length);
    const widgets = [
      ...view.contentDOM.querySelectorAll(".cm-list-number-widget"),
    ].map((widget) => widget.textContent);
    expect(widgets).toEqual(["5.", "1)"]);
  });
});
