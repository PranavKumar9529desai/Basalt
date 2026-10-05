import { afterEach, describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src/editor-groups";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

let activeView: EditorView | null = null;

function buildEditor(doc: string, selection?: EditorSelection | number) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);

  const groups = createEditorExtensionGroups({
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
  });

  const extensions = [
    ...groups.base,
    ...groups.syntax,
    ...groups.input,
    ...groups.livePreview,
    ...groups.suggestions,
    ...groups.links,
    ...groups.blockWidgets,
  ];

  const view = new EditorView({
    doc,
    parent,
    selection:
      typeof selection === "number"
        ? { anchor: selection }
        : (selection ?? { anchor: 0 }),
    extensions,
  });

  activeView = view;
  return { view, parent, groups };
}

function dispatchKey(
  view: EditorView,
  key: string,
  mods?: { ctrl?: boolean; shift?: boolean },
): boolean {
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: mods?.ctrl ?? false,
    shiftKey: mods?.shift ?? false,
    bubbles: true,
    cancelable: true,
  });
  view.contentDOM.dispatchEvent(event);
  return event.defaultPrevented;
}

afterEach(() => {
  if (activeView) {
    activeView.destroy();
    activeView = null;
  }
  document.body.innerHTML = "";
});

describe("Editor keymaps & authoring extensions (Consolidated)", () => {
  it("prevents default on Backspace and deletes synchronously in-memory (ADR-040 §5)", () => {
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
