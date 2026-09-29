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

describe("Backspace and deletion keymaps (preventing native contenteditable backlog)", () => {
  it("handles and prevents Backspace keydown, deleting character synchronously", () => {
    const { view } = buildEditor("Hello world", 5); // caret right after "Hello"
    const event = new KeyboardEvent("keydown", {
      key: "Backspace",
      bubbles: true,
      cancelable: true,
    });

    view.contentDOM.dispatchEvent(event);

    // If defaultKeymap is missing, event.defaultPrevented will be false
    // and doc will NOT be modified on keydown, causing WebKit to queue native deletions!
    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("Hell world");
  });

  it("handles and prevents Delete keydown, deleting forward synchronously", () => {
    const { view } = buildEditor("Hello world", 5);
    const event = new KeyboardEvent("keydown", {
      key: "Delete",
      bubbles: true,
      cancelable: true,
    });

    view.contentDOM.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("Helloworld");
  });

  it("handles and prevents Mod-Backspace keydown, deleting word backward", () => {
    const { view } = buildEditor("Hello world", 11);
    const event = new KeyboardEvent("keydown", {
      key: "Backspace",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });

    view.contentDOM.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("Hello ");
  });

  it("handles and prevents Backspace keydown between bracket pair, deleting pair", () => {
    const { view } = buildEditor("()", 1); // caret between '(' and ')'
    const event = new KeyboardEvent("keydown", {
      key: "Backspace",
      bubbles: true,
      cancelable: true,
    });

    view.contentDOM.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });
});
