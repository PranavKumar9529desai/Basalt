import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { linkHoverPlugin } from "../../src/syntax/link-hover-plugin";
import { blockHostFacet } from "../../src/block-widgets/registry";

describe("linkHoverPlugin", () => {
  let view: EditorView;
  let parent: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    parent = document.createElement("div");
    document.body.appendChild(parent);
  });

  afterEach(() => {
    vi.useRealTimers();
    view?.destroy();
    parent?.remove();
  });

  it("fires onHoverLink after dwellTime when hovering over a link element", () => {
    const onHoverLink = vi.fn();
    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        extensions: [linkHoverPlugin({ onHoverLink, dwellTime: 200 })],
      }),
      parent,
    });

    const linkSpan = document.createElement("span");
    linkSpan.className = "cm-live-wikilink";
    linkSpan.dataset.linkTarget = "MyNote.md";
    linkSpan.dataset.linkSubpath = "Heading";
    view.contentDOM.appendChild(linkSpan);

    linkSpan.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, cancelable: true }),
    );

    expect(onHoverLink).not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);

    expect(onHoverLink).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "MyNote.md",
        subpath: "Heading",
        anchorEl: linkSpan,
      }),
    );
  });

  it("triggers immediately if modifier key (Ctrl/Cmd) is held", () => {
    const onHoverLink = vi.fn();
    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        extensions: [linkHoverPlugin({ onHoverLink, dwellTime: 300 })],
      }),
      parent,
    });

    const linkSpan = document.createElement("span");
    linkSpan.className = "cm-live-wikilink";
    linkSpan.dataset.linkTarget = "MyNote.md";
    view.contentDOM.appendChild(linkSpan);

    linkSpan.dispatchEvent(
      new MouseEvent("mouseover", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    );

    expect(onHoverLink).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "MyNote.md",
        anchorEl: linkSpan,
      }),
    );
  });

  it("ignores mouseover/mouseout transitions between descendant nodes inside the link", () => {
    const onHoverLeave = vi.fn();
    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        extensions: [linkHoverPlugin({ onHoverLeave, dwellTime: 200 })],
      }),
      parent,
    });

    const linkSpan = document.createElement("span");
    linkSpan.className = "cm-live-wikilink";
    linkSpan.dataset.linkTarget = "MyNote.md";
    const childStrong = document.createElement("strong");
    childStrong.textContent = "bold alias";
    linkSpan.appendChild(childStrong);
    view.contentDOM.appendChild(linkSpan);

    // Mouse moving from linkSpan to childStrong (relatedTarget is inside linkSpan)
    linkSpan.dispatchEvent(
      new MouseEvent("mouseout", {
        bubbles: true,
        cancelable: true,
        relatedTarget: childStrong,
      }),
    );

    expect(onHoverLeave).not.toHaveBeenCalled();
  });

  it("reports the surface's source path with the hover", () => {
    const onHoverLink = vi.fn();
    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        extensions: [
          blockHostFacet.of({ sourcePath: () => "notes/Host.md" }),
          linkHoverPlugin({ onHoverLink, dwellTime: 0 }),
        ],
      }),
      parent,
    });

    const linkSpan = document.createElement("span");
    linkSpan.className = "cm-live-wikilink";
    linkSpan.dataset.linkTarget = "./Sibling.md";
    view.contentDOM.appendChild(linkSpan);

    linkSpan.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, cancelable: true }),
    );
    vi.advanceTimersByTime(0);

    expect(onHoverLink).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "./Sibling.md",
        sourcePath: "notes/Host.md",
      }),
    );
  });

  it("dismisses hover on document edit", () => {
    const onDismissHover = vi.fn();
    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        extensions: [linkHoverPlugin({ onDismissHover })],
      }),
      parent,
    });

    view.dispatch({
      changes: { from: 0, to: 5, insert: "bye" },
    });

    expect(onDismissHover).toHaveBeenCalled();
  });

  it("dismisses hover on editor scroll", () => {
    const onDismissHover = vi.fn();
    view = new EditorView({
      state: EditorState.create({
        doc: "hello world",
        extensions: [linkHoverPlugin({ onDismissHover })],
      }),
      parent,
    });

    view.scrollDOM.dispatchEvent(new Event("scroll"));

    expect(onDismissHover).toHaveBeenCalled();
  });
});
