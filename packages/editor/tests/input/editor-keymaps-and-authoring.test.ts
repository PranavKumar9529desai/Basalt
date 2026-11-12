import { afterEach, describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import {
  buildKeymapEditor as buildEditor,
  destroyKeymapEditor,
  dispatchKeyEvent as dispatchKey,
} from "../_helpers/keymap-harness";

afterEach(destroyKeymapEditor);

describe("Editor keymaps & authoring extensions (Consolidated)", () => {
  it("prevents default on Backspace and deletes synchronously in-memory (ADR-033 §5)", () => {
    const { view } = buildEditor("Hello world", 11);
    const prevented = dispatchKey(view, "Backspace");
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("Hello worl");
  });

  it("deletes words backward on Mod+Backspace synchronously", () => {
    const { view } = buildEditor("Hello world", 11);
    const prevented = dispatchKey(view, "Backspace", { ctrl: true });
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("Hello ");
  });

  it("handles markdown list continuation and clearing empty bullet on Enter", () => {
    const { view } = buildEditor("- First item", 12);
    dispatchKey(view, "Enter");
    expect(view.state.doc.toString()).toBe("- First item\n- ");

    // Pressing Enter on empty bullet clears it
    const { view: emptyView } = buildEditor("- ", 2);
    dispatchKey(emptyView, "Enter");
    expect(emptyView.state.doc.toString()).toBe("");
  });

  it("indents line on Tab and outdents on Shift+Tab outside tables", () => {
    const { view } = buildEditor("Some text", 4);
    dispatchKey(view, "Tab");
    expect(view.state.doc.toString()).toBe("  Some text");

    dispatchKey(view, "Tab", { shift: true });
    expect(view.state.doc.toString()).toBe("Some text");
  });

  it("preserves table navigation precedence over indentWithTab in markdown tables", () => {
    const tableDoc = "| A | B |\n|---|---|\n| 1 | 2 |";
    const { view } = buildEditor(tableDoc, 21); // inside cell "1"
    dispatchKey(view, "Tab");
    // Tab navigates table cells, does not insert space indentation
    expect(view.state.doc.toString()).toBe(tableDoc);
  });

  it("breaks inside a highlight when Enter is not at its closer", () => {
    const doc = "==🔴text==";
    const { view } = buildEditor(doc, 4); // before "text", still inside the span
    dispatchKey(view, "Enter");
    expect(view.state.doc.toString()).toBe("==🔴\ntext==");
    expect(view.state.selection.main.head).toBe(5);
  });

  it("leaves Enter alone when the closer is not adjacent", () => {
    const doc = "==a\nb==\nmore";
    const { view } = buildEditor(doc, doc.indexOf("more"));
    dispatchKey(view, "Enter");
    expect(view.state.doc.toString()).toBe("==a\nb==\n\nmore");
  });

  it("retains multiple selections and renders simulated DOM selection layer", () => {
    const multiSel = EditorSelection.create([
      EditorSelection.range(0, 4),
      EditorSelection.range(6, 10),
    ]);
    const { view, parent } = buildEditor("hello world test", multiSel);
    expect(view.state.selection.ranges.length).toBe(2);
    expect(parent.querySelector(".cm-selectionLayer")).not.toBeNull();
  });

  it("renders special character placeholder for invisible characters", () => {
    const { parent } = buildEditor("Text with \u0000 special");
    expect(parent.querySelector(".cm-specialChar")).not.toBeNull();
  });
});
