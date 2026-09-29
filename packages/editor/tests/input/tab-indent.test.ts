import { afterEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src/editor-groups";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

let activeView: EditorView | null = null;

function buildEditor(doc: string, anchor: number) {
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
    selection: { anchor },
    extensions,
  });

  activeView = view;
  return { view, parent };
}

afterEach(() => {
  if (activeView) {
    activeView.destroy();
    activeView = null;
  }
  document.body.innerHTML = "";
});

describe("Tab indentation and navigation (Phase 2)", () => {
  it("indents line on Tab and outdents on Shift+Tab", () => {
    const { view } = buildEditor("Some text", 4);
    // Press Tab
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("  Some text");

    // Press Shift+Tab
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("Some text");
  });

  it("indents bullet list items on Tab", () => {
    const { view } = buildEditor("- Item 1", 8);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("  - Item 1");
  });

  it("preserves table navigation precedence over indentWithTab", () => {
    const tableDoc = "| A | B |\n|---|---|\n| 1 | 2 |";
    // Place caret in first data cell "1" (offset 21)
    const { view } = buildEditor(tableDoc, 21);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    // In table, Tab navigates to the next cell rather than indenting the line with spaces
    expect(view.state.doc.toString()).toBe(tableDoc);
  });
});
