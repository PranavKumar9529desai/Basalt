import { describe, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { EditorView as CMView, lineNumbers } from "@codemirror/view";
import { attachScrollHeader } from "@workspace/editor";

/**
 * Regression coverage for the scroller-title insertion (ADR-016). The fake
 * view has direct gutter/content children, mirroring what CodeMirror itself
 * creates.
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
  it("prepends the title without moving CM's direct children", () => {
    const { view, scrollDOM, content } = fakeView();
    const slot = document.createElement("div");
    const detach = attachScrollHeader(view, slot);

    const sizer = scrollDOM.querySelector(".basalt-cm-sizer");
    expect(sizer).not.toBeNull();
    expect(scrollDOM.firstElementChild).toBe(sizer);
    expect(sizer?.firstElementChild).toBe(slot);
    // The invariant CM's gutter plugin relies on: content and gutter remain
    // direct scroller children.
    expect(content.parentElement).toBe(scrollDOM);
    expect(slot.classList.contains("cm-scroller-title")).toBe(true);
    expect(view.dom.getAttribute("data-basalt-title")).toBe("true");
    detach();
  });

  it("lets CM insert a gutter before the content after setState", () => {
    const { view, scrollDOM, content } = fakeView();
    const slot = document.createElement("div");
    const detach = attachScrollHeader(view, slot);
    const gutter = document.createElement("div");
    gutter.className = "cm-gutters";

    // Exactly what EditorView's gutter plugin does when it is recreated.
    expect(() => scrollDOM.insertBefore(gutter, content)).not.toThrow();
    expect([...scrollDOM.children]).toEqual([
      scrollDOM.querySelector(".basalt-cm-sizer"),
      gutter,
      content,
    ]);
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
    // view plugin and inserts it before `contentDOM`.
    const next = EditorState.create({
      doc: "second",
      extensions: [lineNumbers()],
    });
    expect(() => view.setState(next)).not.toThrow();
    expect(view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(view.contentDOM.parentElement).toBe(view.scrollDOM);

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
