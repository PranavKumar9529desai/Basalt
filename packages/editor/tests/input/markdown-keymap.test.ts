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

describe("Markdown authoring keymap (Obsidian parity)", () => {
  it("continues bullet list on Enter", () => {
    const { view } = buildEditor("- First item", 12);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("- First item\n- ");
    expect(view.state.selection.main.head).toBe(15);
  });

  it("continues numbered list on Enter", () => {
    const { view } = buildEditor("1. First item", 13);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("1. First item\n2. ");
  });

  it("clears a single empty list item on Enter", () => {
    const { view } = buildEditor("- ", 2);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("");
  });

  it("exits list on double Enter", () => {
    const { view } = buildEditor("- Item 1\n\n- ", 12);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("- Item 1\n\n");
  });

  it("deletes list marker on Backspace via deleteMarkupBackward", () => {
    const { view } = buildEditor("- Item 1\n- ", 11);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("- Item 1\n  ");
  });

  it("preserves code fence sealing priority over markdownKeymap", () => {
    const { view } = buildEditor("```typescript", 13);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe("```typescript\n\n```");
  });
});
