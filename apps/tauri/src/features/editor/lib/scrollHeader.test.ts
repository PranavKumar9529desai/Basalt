import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  EditorView as CMView,
  lineNumbers,
  type EditorView,
} from "@codemirror/view";
import { attachScrollHeader } from "@workspace/editor";

/**
 * Regression coverage for the scroller-title insertion (ADR-016). The helper
 * mirrors Obsidian's `.cm-sizer > .cm-contentContainer` tree; that reparenting
 * is only legal because the `@codemirror/view` gutter-parent patch is applied
 * (see `patches/@codemirror%2Fview@6.39.15.patch`).
 */
function fakeView(): {
  view: EditorView;
  editorDom: HTMLElement;
  scrollDOM: HTMLElement;
  content: HTMLElement;
} {
  const editorDom = document.createElement("div");
  const scrollDOM = document.createElement("div");
  const content = document.createElement("div");
  content.className = "cm-content";
  scrollDOM.appendChild(content);
  editorDom.appendChild(scrollDOM);
  return {
    view: { dom: editorDom, scrollDOM } as unknown as EditorView,
    editorDom,
    scrollDOM,
    content,
  };
}

describe("attachScrollHeader", () => {
  it("moves content into the Obsidian sizer tree", () => {
    const { view, scrollDOM, content } = fakeView();
    const slot = document.createElement("div");
    const detach = attachScrollHeader(view, slot);

    const sizer = scrollDOM.querySelector(".cm-sizer");
    const container = sizer?.querySelector(".cm-contentContainer");
    expect(sizer).not.toBeNull();
    expect(scrollDOM.firstElementChild).toBe(sizer);
    expect(sizer?.firstElementChild).toBe(slot);
    expect(container?.firstElementChild).toBe(content);
    expect(slot.classList.contains("cm-scroller-title")).toBe(true);
    expect(slot.classList.contains("inline-title")).toBe(true);
    expect(view.dom.getAttribute("data-basalt-title")).toBe("true");
    detach();
  });

  it("survives a real EditorView.setState with a gutter plugin", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new CMView({
      parent,
      state: EditorState.create({ doc: "first", extensions: [lineNumbers()] }),
    });
    const slot = document.createElement("div");
    const detach = attachScrollHeader(view, slot);

    // `showTab` swaps the whole state on tab open; CM recreates its gutter
    // view plugin and inserts it next to `contentDOM`.
    const next = EditorState.create({
      doc: "second",
      extensions: [lineNumbers()],
    });
    expect(() => view.setState(next)).not.toThrow();
    expect(view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(view.contentDOM.parentElement?.className).toBe(
      "cm-contentContainer",
    );
    expect(view.contentDOM.parentElement?.querySelector(".cm-gutters")).not.toBeNull();

    detach();
    view.destroy();
    parent.remove();
  });

  it("restores the scroller children on detach", () => {
    const { view, scrollDOM, content } = fakeView();
    const slot = document.createElement("div");
    const detach = attachScrollHeader(view, slot);
    detach();

    expect([...scrollDOM.children]).toEqual([content]);
    expect(view.dom.hasAttribute("data-basalt-title")).toBe(false);
  });

  it("removes the slot from the DOM even if called repeatedly", () => {
    const { view, scrollDOM, content } = fakeView();
    const slot = document.createElement("div");
    const detachA = attachScrollHeader(view, slot);
    const detachB = attachScrollHeader(view, slot);
    detachA();
    detachB();

    expect([...scrollDOM.children]).toEqual([content]);
    expect(view.dom.hasAttribute("data-basalt-title")).toBe(false);
  });
});
