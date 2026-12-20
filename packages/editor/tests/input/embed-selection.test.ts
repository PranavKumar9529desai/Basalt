/**
 * Embed keyboard interaction — selection, field editing, resize, delete,
 * clipboard, and the raw-reveal height reservation (Obsidian's
 * image-selection model on Basalt's single live-preview decoration source).
 *
 * Single-widget selection is CodeMirror's native raw-span selection with the
 * universal widget selection overlay (ADR-0142).
 */
import { describe, expect, it, vi } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { createEditorExtensions, type EditorConfig } from "../../src";
import { resolveAssetFacet } from "../../src/facets";
import {
  embedFieldInsertPos,
  embedFieldRanges,
} from "../../src/input/embed-utils";
import { findEmbedWidget } from "../../src/input/embed-lookup";
import { contextMenuExtension } from "../../src/input/context-menu";
import { isSelected as isOverlaySelected } from "../_helpers/widget-selection";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
} from "../../src/block-widgets/registry";
import { mediaBlockSpec } from "../../src/block-widgets/media-widget";
import { testMarkdownFixture } from "../_helpers/test-fixture";
import {
  dispatchKeyEvent,
  focusPreview,
} from "../_helpers/keymap-harness";

const ASSETS: Record<string, string> = {
  "pic.png": "asset:///vault/pic.png",
  "clip.mp4": "asset:///vault/clip.mp4",
};

function resolveAsset(target: string): string | null {
  return ASSETS[target] ?? null;
}

/** The fixture builds decorations without the editor config, so the media spec
 *  and its host capability are registered explicitly. */
function mediaExtensions(resolve: (target: string) => string | null) {
  return [
    resolveAssetFacet.of(resolve),
    blockWidgetSpecsFacet.of(mediaBlockSpec),
    blockHostFacet.of({ resolveAsset: resolve }),
    blockWidgetKernel,
  ];
}

function mount(
  doc: string,
  caret = 0,
  overrides: Partial<EditorConfig> = {},
  extras: Extension[] = [],
): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: caret },
      extensions: [
        createEditorExtensions({
          resolveAsset,
          onOpenLink: () => undefined,
          ...overrides,
        }),
        ...extras,
      ],
    }),
    parent,
  });
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  return view;
}

/** The native single non-empty selection range as `{ from, to }`, or null. */
function selection(view: EditorView): { from: number; to: number } | null {
  if (view.state.selection.ranges.length !== 1) return null;
  const main = view.state.selection.main;
  return main.empty ? null : { from: main.from, to: main.to };
}

function press(view: EditorView, key: string): boolean {
  return dispatchKeyEvent(view, key);
}

function mediaFrame(view: EditorView): HTMLElement | null {
  return (
    view.dom
      .querySelector(".cm-embed-media")
      ?.closest<HTMLElement>(".cm-block-frame") ?? null
  );
}

/** Selecting is arrow-driven from an embed edge. */
function selectAt(view: EditorView, caret: number): void {
  view.dispatch({ selection: { anchor: caret } });
  const widget = findEmbedWidget(view.state, caret);
  expect(widget).not.toBeNull();
  expect(press(view, widget!.from === caret ? "ArrowRight" : "ArrowLeft")).toBe(
    true,
  );
  expect(selection(view)).not.toBeNull();
}

describe("embed source fields", () => {
  it("splits wikilink embeds into url, alias and size", () => {
    expect(embedFieldRanges("![[pic.png]]", 0)).toEqual([
      { id: "url", from: 3, to: 10 },
    ]);
    expect(embedFieldRanges("![[pic.png|Chart]]", 0)).toEqual([
      { id: "url", from: 3, to: 10 },
      { id: "alias", from: 11, to: 16 },
    ]);
    expect(embedFieldRanges("![[pic.png|300x200]]", 0)).toEqual([
      { id: "url", from: 3, to: 10 },
      { id: "width", from: 11, to: 18 },
    ]);
    expect(embedFieldRanges("![[pic.png|Chart|300]]", 0)).toEqual([
      { id: "url", from: 3, to: 10 },
      { id: "alias", from: 11, to: 16 },
      { id: "width", from: 17, to: 20 },
    ]);
  });

  it("splits markdown images, keeping the title out of the url range", () => {
    expect(embedFieldRanges("![alt](pic.png)", 0)).toEqual([
      { id: "alias", from: 2, to: 5 },
      { id: "url", from: 7, to: 14 },
    ]);
    expect(embedFieldRanges('![alt|300](pic.png "t")', 0)).toEqual([
      { id: "alias", from: 2, to: 5 },
      { id: "width", from: 6, to: 9 },
      { id: "url", from: 11, to: 18 },
    ]);
    expect(embedFieldRanges("![300](pic.png)", 0)).toEqual([
      { id: "width", from: 2, to: 5 },
      { id: "url", from: 7, to: 14 },
    ]);
    expect(embedFieldRanges("not an embed", 0)).toEqual([]);
  });

  it("offers an insertion point for a missing segment", () => {
    expect(embedFieldInsertPos("![[pic.png]]", 0)).toBe(10);
    expect(embedFieldInsertPos("![](pic.png)", 0)).toBe(2);
    expect(embedFieldInsertPos("![alt](pic.png)", 0)).toBe(5);
  });
});

describe("embed atomicity", () => {
  it("marks resolved media and remote chips atomic, fallback chips not", () => {
    const doc =
      "line above\n![[pic.png]]\n\n![](https://example.com/a.png)\n\n![[missing.png]]";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: mediaExtensions(resolveAsset),
    });

    const media = report.replaces.filter(
      (entry) => entry.widget === "BlockWidget",
    );
    expect(media.length).toBe(1);
    expect(media[0].atomic).toBe(true);

    const remote = report.replaces.filter(
      (entry) => entry.widget === "RemoteImageChipWidget",
    );
    expect(remote.length).toBe(1);
    expect(remote[0].atomic).toBe(true);

    const fuzzy = report.replaces.filter(
      (entry) => entry.widget === "EmbedChipWidget",
    );
    expect(fuzzy.length).toBe(1);
    expect(fuzzy[0].atomic).toBe(false);
  });
});

describe("embed selection", () => {
  it("selects at the start edge and exits to the end edge", () => {
    const view = mount("![[pic.png]]");
    expect(selection(view)).toBeNull();

    expect(press(view, "ArrowRight")).toBe(true);
    expect(selection(view)).toEqual({ from: 0, to: 12 });
    expect(view.state.selection.main.head).toBe(12);
    expect(isOverlaySelected(mediaFrame(view))).toBe(true);
    expect(view.dom.querySelector(".is-embed-selected")).toBeNull();
    expect(view.dom.classList.contains("cm-embed-selected")).toBe(false);
    expect(view.contentDOM.dataset.singleEmbedSelected).toBe("true");

    expect(press(view, "ArrowRight")).toBe(true);
    expect(view.state.selection.main.head).toBe(12);
    expect(selection(view)).toBeNull();
    expect(isOverlaySelected(mediaFrame(view))).toBe(false);
    expect(view.contentDOM.dataset.singleEmbedSelected).toBeUndefined();
  });

  it("omits data-single-embed-selected for multi-block selections", () => {
    const view = mount("hello\n![[pic.png]]");
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    expect(isOverlaySelected(mediaFrame(view))).toBe(true);
    expect(view.contentDOM.dataset.singleEmbedSelected).toBeUndefined();
  });

  it("mirrors on ArrowLeft from the end edge", () => {
    const view = mount("line\n![[pic.png]]", 17);
    expect(press(view, "ArrowLeft")).toBe(true);
    expect(selection(view)).toEqual({ from: 5, to: 17 });
    expect(view.state.selection.main.head).toBe(5);
    expect(isOverlaySelected(mediaFrame(view))).toBe(true);

    expect(press(view, "ArrowLeft")).toBe(true);
    expect(view.state.selection.main.head).toBe(5);
    expect(selection(view)).toBeNull();
    expect(isOverlaySelected(mediaFrame(view))).toBe(false);
  });

  it("leaves arrow motion alone when no embed adjoins the caret", () => {
    const view = mount("plain text");
    press(view, "ArrowRight");
    expect(view.state.selection.main.head).toBe(1);
    expect(selection(view)).toBeNull();
  });

  it("resolves the live widget from the decoration set", () => {
    const view = mount("![[pic.png]]");
    const widget = findEmbedWidget(view.state, 0);
    expect(widget).not.toBeNull();
    expect(widget?.from).toBe(0);
    expect(widget?.to).toBe(12);
    expect(findEmbedWidget(view.state, 6)).toBeNull();
  });

  it("keeps the same <img> element when the selection changes", () => {
    const view = mount("![[pic.png]]");
    const node = view.dom.querySelector(".cm-embed-media");
    expect(node).not.toBeNull();

    press(view, "ArrowRight");
    expect(selection(view)).not.toBeNull();

    // Same element: rebuilding it would reload the image bytes.
    expect(view.dom.querySelector(".cm-embed-media")).toBe(node);
    expect(isOverlaySelected(node!.closest(".cm-block-frame"))).toBe(true);
  });

  it("selects the embed the caret is leaving when two abut", () => {
    const view = mount("![[pic.png]]![[clip.mp4]]", 0);
    press(view, "ArrowRight");
    expect(selection(view)).toEqual({ from: 0, to: 12 });
    press(view, "ArrowRight"); // exit to the shared boundary
    expect(view.state.selection.main.head).toBe(12);
    expect(selection(view)).toBeNull();

    // ArrowLeft at the boundary selects the embed that ends there…
    press(view, "ArrowLeft");
    expect(selection(view)).toEqual({ from: 0, to: 12 });
    press(view, "ArrowRight");
    expect(selection(view)).toBeNull();

    // …and ArrowRight selects the one that starts there.
    press(view, "ArrowRight");
    expect(selection(view)).toEqual({ from: 12, to: 25 });
  });

  it("selects a remote-image chip with a native range and the overlay", () => {
    const doc = "before ![shot](https://cdn.example.com/shot.png) after";
    const raw = "![shot](https://cdn.example.com/shot.png)";
    const from = doc.indexOf(raw);
    const to = from + raw.length;
    const view = mount(doc, from);

    expect(press(view, "ArrowRight")).toBe(true);
    expect(selection(view)).toEqual({ from, to });
    const chip = view.dom.querySelector(".cm-remote-image");
    expect(chip).not.toBeNull();
    expect(isOverlaySelected(chip)).toBe(true);
    expect(chip!.classList.contains("is-embed-selected")).toBe(false);

    expect(press(view, "ArrowRight")).toBe(true);
    expect(selection(view)).toBeNull();
    expect(view.state.selection.main.head).toBe(to);
    expect(isOverlaySelected(chip)).toBe(false);
  });
});

describe("embed pointer interaction", () => {
  it("selects on the first click and opens the viewer on the second", () => {
    const open = vi.fn();
    const view = mount("line\n![[pic.png]]", 0, { openImageLightbox: open });
    const image = view.dom.querySelector<HTMLImageElement>(
      ".cm-embed-media img",
    );
    expect(image).not.toBeNull();

    image!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(selection(view)).toEqual({ from: 5, to: 17 });
    expect(isOverlaySelected(mediaFrame(view))).toBe(true);
    expect(open).not.toHaveBeenCalled();

    view.dom
      .querySelector<HTMLImageElement>(".cm-embed-media img")!
      .dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("clears a widget selection when clicking outside through CodeMirror", () => {
    const view = mount("before ![[pic.png]] after", 7);
    selectAt(view, 7);
    expect(selection(view)).toEqual({ from: 7, to: 19 });
    expect(isOverlaySelected(mediaFrame(view))).toBe(true);

    // jsdom has no layout geometry; give CodeMirror the click position.
    view.posAndSideAtCoords = () =>
      ({ pos: 0, assoc: 1, side: 1 }) as ReturnType<
        EditorView["posAndSideAtCoords"]
      >;
    view.contentDOM.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        detail: 1,
        clientX: 0,
        clientY: 0,
      }),
    );
    document.dispatchEvent(
      new MouseEvent("mouseup", { bubbles: true, cancelable: true }),
    );

    expect(selection(view)).toBeNull();
    expect(isOverlaySelected(mediaFrame(view))).toBe(false);
  });

  it("forwards a right-click with the embed span and reset source", () => {
    const menu = vi.fn();
    const view = mount("line\n![[pic.png|320]]", 0, {}, [
      contextMenuExtension(menu),
    ]);
    const image = view.dom.querySelector<HTMLImageElement>(
      ".cm-embed-media img",
    );
    expect(image).not.toBeNull();

    image!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 12,
        clientY: 34,
      }),
    );

    // One call: the widget's own forwarding, not the editor DOM handler
    // (`ignoreEvent` keeps the native contextmenu out of CM).
    expect(menu).toHaveBeenCalledTimes(1);
    const state = menu.mock.calls[0]?.[0];
    expect(state).toMatchObject({ x: 12, y: 34 });
    expect(state.embed).toMatchObject({
      from: 5,
      to: 21,
      kind: "image",
    });
    expect(state.embed.resetText).toBe("![[pic.png]]");
  });
});

describe("embed field editing", () => {
  it("Enter reveals raw and selects the URL of a wikilink embed", () => {
    const view = mount("![[pic.png]]");
    selectAt(view, 0);
    expect(press(view, "Enter")).toBe(true);

    expect(view.state.selection.main.from).toBe(3);
    expect(view.state.selection.main.to).toBe(10);
    // The caret is inside the embed, which is what triggers the kernel's
    // beside-source preview.
    expect(view.dom.querySelector(".cm-embed-media")).not.toBeNull();
  });

  it("Enter selects the URL of a markdown image, title excluded", () => {
    const view = mount('![alt](pic.png "t")');
    selectAt(view, 0);
    expect(press(view, "Enter")).toBe(true);

    expect(view.state.selection.main.from).toBe(7);
    expect(view.state.selection.main.to).toBe(14);
  });

  it("Tab selects the alias, and the size when there is no alias", () => {
    const withAlias = mount("![[pic.png|Chart]]");
    selectAt(withAlias, 0);
    expect(press(withAlias, "Tab")).toBe(true);
    expect(withAlias.state.selection.main.from).toBe(11);
    expect(withAlias.state.selection.main.to).toBe(16);

    const sizeOnly = mount("![[pic.png|300]]");
    selectAt(sizeOnly, 0);
    expect(press(sizeOnly, "Tab")).toBe(true);
    expect(sizeOnly.state.selection.main.from).toBe(11);
    expect(sizeOnly.state.selection.main.to).toBe(14);
  });

  it("Tab cycles through the fields once the source is revealed", () => {
    const view = mount("![[pic.png|Chart|300]]");
    selectAt(view, 0);
    press(view, "Tab"); // alias
    expect(view.state.selection.main.from).toBe(11);
    press(view, "Tab"); // width
    expect(view.state.selection.main.from).toBe(17);
    expect(view.state.selection.main.to).toBe(20);
    press(view, "Tab"); // wraps to url
    expect(view.state.selection.main.from).toBe(3);
  });

  it("Escape leaves editing, then clears the selection", () => {
    const view = mount("![[pic.png]]");
    selectAt(view, 0);
    press(view, "Enter");

    expect(press(view, "Escape")).toBe(true);
    expect(selection(view)).toEqual({ from: 0, to: 12 });

    expect(press(view, "Escape")).toBe(true);
    expect(selection(view)).toBeNull();
    expect(view.state.selection.main.head).toBe(0);
  });

  it("Enter again leaves editing without losing the selection", () => {
    const view = mount("![[pic.png]]");
    selectAt(view, 0);
    press(view, "Enter");
    expect(press(view, "Enter")).toBe(true);
    expect(selection(view)).toEqual({ from: 0, to: 12 });
  });
});

describe("embed selection after mapped edits", () => {
  const EMBED = "![[pic.png]]";

  /** Insert above the embed (mid-line, so the decoration set maps instead of
   *  rebuilding) and return the embed's mapped span. */
  function shiftAbove(view: EditorView): { from: number; to: number } {
    view.dispatch({ changes: { from: 2, insert: "X" } });
    const from = view.state.doc.toString().indexOf(EMBED);
    return { from, to: from + EMBED.length };
  }

  /** Select the embed, then edit above it: the decoration maps, so the
   *  selection span moves while the widget instance keeps the old one. */
  function selectThenShift(
    view: EditorView,
  ): { from: number; to: number } {
    const initial = view.state.doc.toString().indexOf(EMBED);
    view.dispatch({
      selection: { anchor: initial, head: initial + EMBED.length },
    });
    const span = shiftAbove(view);
    expect(view.state.selection.main.from).toBe(span.from);
    expect(view.state.selection.main.to).toBe(span.to);
    return span;
  }

  it("lookup returns the mapped span after an edit above", () => {
    const view = mount(`above\n${EMBED}`, 0);
    const span = shiftAbove(view);

    const widget = findEmbedWidget(view.state, span.from, "from");
    expect(widget).not.toBeNull();
    expect(widget?.from).toBe(span.from);
    expect(widget?.to).toBe(span.to);
  });

  it("Enter-to-edit selects the URL inside the mapped span", () => {
    const view = mount(`above\n${EMBED}`, 0);
    const span = selectThenShift(view);

    expect(press(view, "Enter")).toBe(true);
    expect(view.state.selection.main.from).toBe(span.from + 3);
    expect(view.state.selection.main.to).toBe(span.from + 10);
  });

  it("selectedWidget actions (resize) rewrite the mapped span", () => {
    const view = mount(`above\n${EMBED}`, 0);
    selectThenShift(view);

    expect(press(view, "+")).toBe(true);
    expect(view.state.doc.toString()).toBe("abXove\n![[pic.png|325]]");
  });

  it("keeps a beside-source point widget's descriptor mapped", () => {
    const view = mount(`above\n${EMBED}`, 8);
    focusPreview(view);
    view.dispatch({ selection: { anchor: 8 } });
    // The beside-source preview is a point at the end of the embed's line.
    expect(findEmbedWidget(view.state, 18, "from")).not.toBeNull();

    view.dispatch({ changes: { from: 2, insert: "X" } });

    const widget = findEmbedWidget(view.state, 19, "from");
    expect(widget?.from).toBe(7);
    expect(widget?.to).toBe(19);
  });

  it("keeps the mounted widget's DOM span in lockstep", () => {
    const view = mount(`above\n${EMBED}`, 0);
    const span = shiftAbove(view);
    const frame = mediaFrame(view);
    expect(frame?.dataset.widgetFrom).toBe(String(span.from));
    expect(frame?.dataset.widgetTo).toBe(String(span.to));
  });
});

describe("embed mutations", () => {
  it("+ / - step the declared width by 25px and 0 resets it", () => {
    const view = mount("![[pic.png|300]]");
    selectAt(view, 0);

    expect(press(view, "+")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png|325]]");
    expect(selection(view)).not.toBeNull();
    expect(press(view, "=")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png|350]]");
    expect(press(view, "-")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png|325]]");
    expect(press(view, "0")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png]]");
  });

  it("resizes an unsized embed from the default 300px", () => {
    const view = mount("![[pic.png]]");
    selectAt(view, 0);
    expect(press(view, "+")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png|325]]");
  });

  it("writes the size into a markdown image's alt suffix", () => {
    const view = mount("![alt](pic.png)", 0);
    selectAt(view, 0);
    expect(press(view, "-")).toBe(true);
    expect(view.state.doc.toString()).toBe("![alt|275](pic.png)");
  });

  it("Space opens the selected embed's own surface", () => {
    const openImageLightbox = vi.fn();
    const view = mount("![[pic.png]]", 0, { openImageLightbox });
    selectAt(view, 0);
    // A real keydown for the space bar carries `key: " "`.
    expect(press(view, " ")).toBe(true);
    expect(openImageLightbox).toHaveBeenCalledTimes(1);
    expect(openImageLightbox.mock.calls[0][0]).toHaveLength(1);
  });

  it("consumes Space on an embed with no open surface", () => {
    const view = mount("![[clip.mp4]]", 0);
    selectAt(view, 0);
    expect(press(view, " ")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[clip.mp4]]");
  });

  it("consumes a reset that changes nothing", () => {
    const view = mount("![[pic.png]]", 0);
    selectAt(view, 0);
    expect(press(view, "0")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png]]");
  });

  it("Backspace and Delete remove the whole span", () => {
    const backspace = mount("before ![[pic.png]] after", 7);
    selectAt(backspace, 7);
    expect(press(backspace, "Backspace")).toBe(true);
    expect(backspace.state.doc.toString()).toBe("before  after");
    expect(selection(backspace)).toBeNull();

    const del = mount("before ![[pic.png]] after", 7);
    selectAt(del, 7);
    expect(press(del, "Delete")).toBe(true);
    expect(del.state.doc.toString()).toBe("before  after");
  });

  it("undo restores a deleted embed span", () => {
    const doc = "before ![[pic.png]] after";
    const view = mount(doc, 7);
    selectAt(view, 7);
    expect(press(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("before  after");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });
});

describe("resize shortcuts scope", () => {
  it("does not resize on multi-block selections", () => {
    const doc = "![[pic.png]]\n\n![[clip.mp4]]";
    const view = mount(doc, 0);
    view.dispatch({ selection: { anchor: 0, head: doc.length } });
    expect(press(view, "+")).toBe(false);
    expect(press(view, "=")).toBe(false);
    expect(press(view, "-")).toBe(false);
    expect(press(view, "0")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("does not resize on non-media selections", () => {
    const doc = "plain text\n\n![[pic.png]]";
    const view = mount(doc, 0);
    view.dispatch({ selection: { anchor: 0, head: 10 } });
    expect(press(view, "+")).toBe(false);
    expect(press(view, "-")).toBe(false);
    expect(press(view, "0")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);

    // A non-media block widget selection is not a resize target either.
    const mathDoc = "$$\nx^2\n$$\n\n![[pic.png]]";
    const math = mount(mathDoc, 0);
    const mathSpan = "$$\nx^2\n$$";
    math.dispatch({ selection: { anchor: 0, head: mathSpan.length } });
    expect(isOverlaySelected(mathFrame(math))).toBe(true);
    expect(press(math, "+")).toBe(false);
    expect(math.state.doc.toString()).toBe(mathDoc);
  });

  it("does not fire resize shortcuts on a selected remote-image chip", () => {
    const doc = "before ![shot](https://cdn.example.com/shot.png) after";
    const raw = "![shot](https://cdn.example.com/shot.png)";
    const from = doc.indexOf(raw);
    const view = mount(doc, from);
    expect(press(view, "ArrowRight")).toBe(true);
    expect(selection(view)).toEqual({ from, to: from + raw.length });
    expect(press(view, "+")).toBe(false);
    expect(press(view, "0")).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });
});

function mathFrame(view: EditorView): HTMLElement | null {
  return (
    view.dom
      .querySelector(".cm-math-block")
      ?.closest<HTMLElement>(".cm-block-frame") ?? null
  );
}

describe("embed clipboard", () => {
  function clipboardEvent(type: "copy" | "cut"): {
    event: Event;
    data: Record<string, string>;
  } {
    const data: Record<string, string> = {};
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        clearData: () => {
          for (const key of Object.keys(data)) delete data[key];
        },
        setData: (format: string, text: string) => {
          data[format] = text;
        },
      },
    });
    return { event, data };
  }

  it("copies the exact source span", () => {
    const doc = "before ![[pic.png]] after";
    const view = mount(doc, 7);
    view.focus();
    selectAt(view, 7);
    const { event, data } = clipboardEvent("copy");
    view.contentDOM.dispatchEvent(event);

    expect(data["text/plain"]).toBe("![[pic.png]]");
    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("cut copies, deletes and undoes through history", () => {
    const doc = "before ![[pic.png]] after";
    const view = mount(doc, 7);
    view.focus();
    selectAt(view, 7);
    const { event, data } = clipboardEvent("cut");
    view.contentDOM.dispatchEvent(event);

    expect(data["text/plain"]).toBe("![[pic.png]]");
    expect(view.state.doc.toString()).toBe("before  after");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("typing replaces the exact selected span in one undo step", () => {
    const doc = "before ![[pic.png]] after";
    const view = mount(doc, 7);
    selectAt(view, 7);
    const range = view.state.selection.main;

    view.dispatch({
      changes: { from: range.from, to: range.to, insert: "Z" },
      selection: { anchor: range.from + 1 },
      userEvent: "input.type",
    });
    expect(view.state.doc.toString()).toBe("before Z after");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });
});

describe("declines without a selection", () => {
  it("does not consume typing keys", () => {
    const view = mount("abc", 1);
    expect(press(view, "+")).toBe(false);
    expect(press(view, "0")).toBe(false);
    expect(view.state.doc.toString()).toBe("abc");
  });

  it("does not consume Backspace or Tab", () => {
    const view = mount("abc", 1);
    expect(press(view, "Backspace")).toBe(true); // default keymap deletes
    expect(view.state.doc.toString()).toBe("bc");
  });
});
