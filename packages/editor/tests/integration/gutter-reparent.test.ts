import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView, gutter, lineNumbers } from "@codemirror/view";

/**
 * CM's gutter view attaches itself relative to `contentDOM`. Upstream inserts
 * into `scrollDOM`, which throws once a host has reparented the content into a
 * wrapper (Obsidian's `.cm-contentContainer` tree). The Basalt patch inserts
 * into `contentDOM.parentNode` instead; these tests pin that behaviour.
 */
function reparent(view: EditorView): HTMLElement {
  const wrapper = document.createElement("div");
  view.scrollDOM.appendChild(wrapper);
  const gutterEl = view.scrollDOM.querySelector(".cm-gutters");
  if (gutterEl) wrapper.appendChild(gutterEl);
  wrapper.appendChild(view.contentDOM);
  return wrapper;
}

describe("gutter reparenting", () => {
  it("survives setState after content moved into a wrapper", () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: "first",
        extensions: [lineNumbers()],
      }),
    });
    const wrapper = reparent(view);

    expect(() =>
      view.setState(
        EditorState.create({ doc: "second", extensions: [lineNumbers()] }),
      ),
    ).not.toThrow();

    expect(wrapper.querySelector(":scope > .cm-gutters")).not.toBeNull();
    expect(wrapper.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(view.contentDOM.parentElement).toBe(wrapper);
    view.destroy();
  });

  it("keeps a side:after gutter in the content wrapper too", () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: "first",
        extensions: [gutter({ side: "after", renderEmptyElements: true })],
      }),
    });
    const wrapper = reparent(view);

    expect(() =>
      view.setState(
        EditorState.create({
          doc: "second",
          extensions: [gutter({ side: "after", renderEmptyElements: true })],
        }),
      ),
    ).not.toThrow();

    const after = view.scrollDOM.querySelector(".cm-gutters-after");
    expect(after).not.toBeNull();
    expect(after?.parentElement).toBe(wrapper);
    view.destroy();
  });
});
