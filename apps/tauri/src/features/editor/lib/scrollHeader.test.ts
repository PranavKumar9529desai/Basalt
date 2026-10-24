import { describe, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";
import { attachScrollHeader } from "@workspace/editor";

/**
 * Smoke test for the scroller-title insertion (ADR-016). Uses a lightweight
 * fake view (dom + scrollDOM) so no real CodeMirror instance or layout pass
 * is needed in jsdom.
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
  it("moves content and title into a centered sizer (Obsidian layout)", () => {
    const { view, scrollDOM, content } = fakeView();
    const slot = document.createElement("div");
    const detach = attachScrollHeader(view, slot);

    const sizer = scrollDOM.querySelector(".basalt-cm-sizer");
    expect(sizer).not.toBeNull();
    expect(scrollDOM.firstChild).toBe(sizer);
    expect(sizer?.firstElementChild).toBe(slot);
    const container = sizer?.querySelector(".basalt-cm-content-container");
    expect(container?.firstElementChild).toBe(content);
    expect(slot.classList.contains("cm-scroller-title")).toBe(true);
    expect(view.dom.getAttribute("data-basalt-title")).toBe("true");
    detach();
  });

  it("restores the DOM to its original children on detach", () => {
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
