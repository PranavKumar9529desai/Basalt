import { afterEach, describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { matchBrackets } from "@codemirror/language";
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
  return { view, parent, groups };
}

afterEach(() => {
  if (activeView) {
    activeView.destroy();
    activeView = null;
  }
  document.body.innerHTML = "";
});

describe("Syntax safety & feedback (Phase 4)", () => {
  it("registers syntax safety extensions in base and input groups", () => {
    const { groups } = buildEditor("");
    expect(groups.base.length).toBeGreaterThan(0);
    expect(groups.input.length).toBeGreaterThan(0);
  });

  it("identifies matching bracket pairs via bracketMatching", () => {
    // In markdown code fence, brackets are parsed by the grammar
    const codeDoc = ["```js", "(10 + 20)", "```"].join("\n");
    // Offset 6 is '(' on line 2
    const { view } = buildEditor(codeDoc, EditorSelection.cursor(6));
    const match = matchBrackets(view.state, 6, 1);
    expect(match).not.toBeNull();
    expect(match?.matched).toBe(true);
    expect(match?.start.from).toBe(6);
    expect(match?.start.to).toBe(7);
  });

  it("renders special character placeholder via highlightSpecialChars", () => {
    // Null byte or control char (e.g. \u0000 or \u0007)
    const docWithSpecial = "Text with \u0000 special";
    const { parent } = buildEditor(docWithSpecial);
    const specialElement = parent.querySelector(".cm-specialChar");
    expect(specialElement).not.toBeNull();
  });
});
