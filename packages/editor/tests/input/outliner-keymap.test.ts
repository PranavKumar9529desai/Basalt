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
  mods?: { ctrl?: boolean; shift?: boolean; alt?: boolean },
): boolean {
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: mods?.ctrl ?? false,
    shiftKey: mods?.shift ?? false,
    altKey: mods?.alt ?? false,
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

describe("Outliner keymap (list subtree operations)", () => {
  it("indents a list item and its subtree on Tab", () => {
    const { view } = buildEditor("- a\n  - b\n- c", 2);
    const prevented = dispatchKey(view, "Tab");
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("    - a\n      - b\n- c");
  });

  it("indents ordered items enough to nest under the CommonMark parser", () => {
    const { view } = buildEditor("1. a\n2. b", 5); // start of "2. b"
    dispatchKey(view, "Tab");
    expect(view.state.doc.toString()).toBe("1. a\n    2. b");
  });

  it("dedents the item and its subtree on Shift-Tab; indent then dedent round-trips", () => {
    const doc = "- a\n  - b\n- c";
    const { view } = buildEditor(doc, 2);
    dispatchKey(view, "Tab");
    expect(view.state.doc.toString()).toBe("    - a\n      - b\n- c");

    dispatchKey(view, "Tab", { shift: true });
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("leaves default Tab indentation untouched off-list", () => {
    const { view } = buildEditor("Some text", 4);
    const prevented = dispatchKey(view, "Tab");
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("  Some text");
  });

  it("keeps default Tab indentation inside fenced code blocks", () => {
    const { view } = buildEditor("```\n- a\n```", 5);
    dispatchKey(view, "Tab");
    expect(view.state.doc.toString()).toBe("```\n  - a\n```");
  });

  it("preserves table cell navigation precedence over the outliner Tab", () => {
    const tableDoc = "| A | B |\n|---|---|\n| 1 | 2 |";
    const { view } = buildEditor(tableDoc, 21); // inside cell "1"
    dispatchKey(view, "Tab");
    // Tab navigates table cells, does not insert space indentation
    expect(view.state.doc.toString()).toBe(tableDoc);
  });

  it("moves an item with its subtree past its previous sibling on Mod-Shift-ArrowUp", () => {
    const { view } = buildEditor("- a\n  - a1\n- b", 13); // on "- b" (the 'b')
    const prevented = dispatchKey(view, "ArrowUp", { ctrl: true, shift: true });
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("- b\n- a\n  - a1");
    // cursor rides along: 'b' keeps its character of the moved item
    expect(view.state.selection.main.head).toBe(2);
  });

  it("move up then down round-trips the document", () => {
    const doc = "- a\n- b\n- c";
    const { view } = buildEditor(doc, 6); // on "- b"
    dispatchKey(view, "ArrowUp", { ctrl: true, shift: true });
    expect(view.state.doc.toString()).toBe("- b\n- a\n- c");

    dispatchKey(view, "ArrowDown", { ctrl: true, shift: true });
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("moves an item with Alt-ArrowUp/Down like Mod-Shift-Arrow", () => {
    const doc = "- a\n- b";
    const { view } = buildEditor(doc, 4); // on "- b"
    const prevented = dispatchKey(view, "ArrowUp", { alt: true });
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("- b\n- a");

    dispatchKey(view, "ArrowDown", { alt: true });
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("does not move an item past the first sibling", () => {
    const doc = "- a\n- b";
    const { view } = buildEditor(doc, 2);
    const prevented = dispatchKey(view, "ArrowUp", { ctrl: true, shift: true });
    expect(prevented).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("does not move an item off-list", () => {
    const doc = "plain text";
    const { view } = buildEditor(doc, 4);
    const prevented = dispatchKey(view, "ArrowDown", { ctrl: true, shift: true });
    expect(prevented).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("flips a task checkbox on Mod-Enter and flips back", () => {
    const { view } = buildEditor("- [ ] a", 6);
    const prevented = dispatchKey(view, "Enter", { ctrl: true });
    expect(prevented).toBe(true);
    expect(view.state.doc.toString()).toBe("- [x] a");

    dispatchKey(view, "Enter", { ctrl: true });
    expect(view.state.doc.toString()).toBe("- [ ] a");
  });

  it("treats any non-x checkbox char as unchecked and toggles to x", () => {
    const { view } = buildEditor("- [/] wip", 6);
    dispatchKey(view, "Enter", { ctrl: true });
    expect(view.state.doc.toString()).toBe("- [x] wip");
  });

  it("falls through to the default Mod-Enter for non-task list items", () => {
    const { view } = buildEditor("- item", 6);
    const prevented = dispatchKey(view, "Enter", { ctrl: true });
    expect(prevented).toBe(true);
    // default Mod-Enter (insertBlankLine) runs — no checkbox added
    expect(view.state.doc.toString()).not.toContain("[");
  });
});
