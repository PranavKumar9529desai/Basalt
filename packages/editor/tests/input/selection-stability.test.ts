import { afterEach, describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensionGroups } from "../../src/editor-groups";

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

let activeView: EditorView | null = null;

function buildEditor(doc: string, selection?: EditorSelection) {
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
    selection: selection ?? { anchor: 0 },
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

describe("Selection & caret stability (Phase 3)", () => {
  it("retains multiple selections without collapsing to primary range", () => {
    const multiSel = EditorSelection.create([
      EditorSelection.range(0, 4),
      EditorSelection.range(6, 10),
    ]);
    const { view } = buildEditor("hello world test", multiSel);

    expect(view.state.selection.ranges.length).toBe(2);
    expect(view.state.selection.ranges[0].from).toBe(0);
    expect(view.state.selection.ranges[0].to).toBe(4);
    expect(view.state.selection.ranges[1].from).toBe(6);
    expect(view.state.selection.ranges[1].to).toBe(10);
  });

  it("applies edits simultaneously across multiple cursors", () => {
    const multiSel = EditorSelection.create([
      EditorSelection.cursor(0),
      EditorSelection.cursor(6),
    ]);
    const { view } = buildEditor("alpha\nbeta\n", multiSel);

    // Insert prefix at both cursor positions
    view.dispatch(
      view.state.changeByRange((range) => ({
        changes: { from: range.from, insert: "> " },
        range: EditorSelection.cursor(range.from + 2),
      })),
    );

    expect(view.state.doc.toString()).toBe("> alpha\n> beta\n");
  });

  it("renders simulated DOM selection layer elements", () => {
    const { parent } = buildEditor("First line\nSecond line", EditorSelection.single(0, 5));
    // drawSelection mounts .cm-selectionLayer within .cm-scroller
    const selectionLayer = parent.querySelector(".cm-selectionLayer");
    expect(selectionLayer).not.toBeNull();
  });
});
