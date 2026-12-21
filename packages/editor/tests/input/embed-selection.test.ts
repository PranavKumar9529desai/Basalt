/**
 * Embed keyboard & pointer interaction (ADR-0146):
 * - Parallel `object focus` (`objectFocusField`) for single `image embed`s
 *   (collapsed caret at edge, zero overlay tint bleed, subtle double ring).
 * - Unified `edit session` (`editSessionField`) for raw field editing.
 * - `Escape` state machine, popup-first precedence, resize, delete, clipboard.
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
import { objectFocusField } from "../../src/input/object-focus";
import { editSessionField } from "../../src/preview/edit-session";
import { contextMenuExtension } from "../../src/input/context-menu";
import { isSelected as isOverlaySelected } from "../_helpers/widget-selection";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
} from "../../src/block-widgets/registry";
import { mediaBlockSpec } from "../../src/block-widgets/media-widget";
import { testMarkdownFixture } from "../_helpers/test-fixture";
import { dispatchKeyEvent, focusPreview } from "../_helpers/keymap-harness";

const ASSETS: Record<string, string> = {
  "pic.png": "asset:///vault/pic.png",
  "clip.mp4": "asset:///vault/clip.mp4",
};

function resolveAsset(target: string): string | null {
  return ASSETS[target] ?? null;
}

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
  focusPreview(view);
  return view;
}

function focused(view: EditorView): { from: number; to: number } | null {
  return view.state.field(objectFocusField, false) ?? null;
}

function press(view: EditorView, key: string): boolean {
  return dispatchKeyEvent(view, key);
}

function focusAt(view: EditorView, caret: number): void {
  view.dispatch({ selection: { anchor: caret } });
  const widget = findEmbedWidget(view.state, caret);
  expect(widget).not.toBeNull();
  expect(press(view, widget!.from === caret ? "ArrowRight" : "ArrowLeft")).toBe(
    true,
  );
  expect(focused(view)).not.toBeNull();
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

    expect(
      report.replaces.filter((entry) => entry.widget === "BlockWidget")[0]?.atomic,
    ).toBe(true);
    expect(
      report.replaces.filter((entry) => entry.widget === "RemoteImageChipWidget")[0]
        ?.atomic,
    ).toBe(true);
    expect(
      report.replaces.filter((entry) => entry.widget === "EmbedChipWidget")[0]
        ?.atomic,
    ).toBe(false);
  });
});

describe("object focus (parallel image focus)", () => {
  it("focuses at the start edge with collapsed caret and exits to the end edge", () => {
    const view = mount("![[pic.png]]");
    expect(focused(view)).toBeNull();

    expect(press(view, "ArrowRight")).toBe(true);
    expect(focused(view)).toEqual({ from: 0, to: 12 });
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.dom.classList.contains("cm-object-focused")).toBe(true);
    expect(view.dom.querySelector(".cm-embed-media.is-object-focused")).not.toBeNull();
    // Single-image focus never triggers the range-selection overlay tint.
    expect(isOverlaySelected(view.dom.querySelector(".cm-block-frame"))).toBe(false);

    expect(press(view, "ArrowRight")).toBe(true);
    expect(focused(view)).toBeNull();
    expect(view.state.selection.main.head).toBe(12);
    view.destroy();
  });

  it("mirrors on ArrowLeft from the end edge", () => {
    const view = mount("![[pic.png]]", 12);
    expect(press(view, "ArrowLeft")).toBe(true);
    expect(focused(view)).toEqual({ from: 0, to: 12 });
    expect(view.state.selection.main.empty).toBe(true);

    expect(press(view, "ArrowLeft")).toBe(true);
    expect(focused(view)).toBeNull();
    expect(view.state.selection.main.head).toBe(0);
    view.destroy();
  });

  it("focuses the image the caret is leaving when two abut", () => {
    const doc = "![[pic.png]][![pic.png]]".replace("[![", "![[");
    const view = mount(doc, 12);
    expect(press(view, "ArrowRight")).toBe(true);
    expect(focused(view)).toEqual({ from: 12, to: 24 });
    expect(press(view, "ArrowLeft")).toBe(true);
    expect(focused(view)).toBeNull();
    expect(view.state.selection.main.head).toBe(12);
    expect(press(view, "ArrowLeft")).toBe(true);
    expect(focused(view)).toEqual({ from: 0, to: 12 });
    view.destroy();
  });

  it("focuses on first click and opens lightbox on second click", () => {
    const openImageLightbox = vi.fn();
    const view = mount("![[pic.png]]", 0, { openImageLightbox });
    const img = view.dom.querySelector<HTMLImageElement>(".cm-embed-media img")!;
    expect(img).not.toBeNull();

    img.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(focused(view)).toEqual({ from: 0, to: 12 });
    expect(openImageLightbox).not.toHaveBeenCalled();

    img.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(openImageLightbox).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it("clears object focus on outside scroller mousedown and Escape without revealing source", () => {
    const view = mount("![[pic.png]]");
    focusAt(view, 0);
    expect(focused(view)).toEqual({ from: 0, to: 12 });

    view.scrollDOM.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(focused(view)).toBeNull();
    expect(view.contentDOM.textContent).not.toContain("![[pic.png]]");

    focusAt(view, 0);
    expect(press(view, "Escape")).toBe(true);
    expect(focused(view)).toBeNull();
    expect(view.state.field(editSessionField, false)).toBeNull();
    expect(view.contentDOM.textContent).not.toContain("![[pic.png]]");
    view.destroy();
  });

  it("forwards right-click context menu with the embed span", () => {
    const onOpenContextMenu = vi.fn();
    const view = mount("![[pic.png|300]]", 0, {}, [
      contextMenuExtension(onOpenContextMenu),
    ]);
    const spy = vi.spyOn(view, "posAtCoords").mockReturnValue(0);
    const media = view.dom.querySelector<HTMLElement>(".cm-embed-media")!;
    media.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 20,
      }),
    );
    spy.mockRestore();
    expect(onOpenContextMenu).toHaveBeenCalledTimes(1);
    expect(onOpenContextMenu.mock.calls[0][0].embed).toMatchObject({
      from: 0,
      to: 16,
      kind: "image",
      resetText: "![[pic.png]]",
    });
    view.destroy();
  });
});

describe("image edit session & field cycling", () => {
  it("Enter opens edit session selecting url, and Enter/Escape return to object focus", () => {
    const view = mount("![[pic.png]]");
    focusAt(view, 0);

    expect(press(view, "Enter")).toBe(true);
    expect(view.state.field(editSessionField, false)).toMatchObject({
      from: 0,
      to: 12,
      kind: "image",
    });
    expect(view.state.selection.main.from).toBe(3);
    expect(view.state.selection.main.to).toBe(10);

    expect(press(view, "Escape")).toBe(true);
    expect(view.state.field(editSessionField, false)).toBeNull();
    expect(focused(view)).toEqual({ from: 0, to: 12 });

    expect(press(view, "Enter")).toBe(true);
    expect(view.state.field(editSessionField, false)?.kind).toBe("image");
    expect(press(view, "Enter")).toBe(true);
    expect(view.state.field(editSessionField, false)).toBeNull();
    expect(focused(view)).toEqual({ from: 0, to: 12 });
    view.destroy();
  });

  it("Tab opens alias/width and cycles fields inside an image edit session", () => {
    const view = mount("![[pic.png|Caption|300]]");
    focusAt(view, 0);

    expect(press(view, "Tab")).toBe(true);
    expect(view.state.doc.sliceString(view.state.selection.main.from, view.state.selection.main.to)).toBe("Caption");

    expect(press(view, "Tab")).toBe(true);
    expect(view.state.doc.sliceString(view.state.selection.main.from, view.state.selection.main.to)).toBe("300");

    expect(press(view, "Tab")).toBe(true);
    expect(view.state.doc.sliceString(view.state.selection.main.from, view.state.selection.main.to)).toBe("pic.png");
    view.destroy();
  });

  it("Enter selects URL of a markdown image with title excluded", () => {
    const view = mount('![alt](pic.png "title")');
    focusAt(view, 0);
    expect(press(view, "Enter")).toBe(true);
    const { from, to } = view.state.selection.main;
    expect(view.state.doc.sliceString(from, to)).toBe("pic.png");
    view.destroy();
  });
});

describe("object focus mutations & clipboard", () => {
  it("resizes by 25px grid on +/- and resets on 0 while keeping object focus", () => {
    const view = mount("![[pic.png|300]]");
    focusAt(view, 0);

    expect(press(view, "+")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png|325]]");
    expect(focused(view)).toEqual({ from: 0, to: 16 });

    expect(press(view, "-")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png|300]]");

    expect(press(view, "0")).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png]]");
    view.destroy();
  });

  it("Space opens the lightbox on a focused image", () => {
    const openImageLightbox = vi.fn();
    const view = mount("![[pic.png]]", 0, { openImageLightbox });
    focusAt(view, 0);
    expect(press(view, " ")).toBe(true);
    expect(openImageLightbox).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it("Backspace and Delete remove the focused image and undo restores it", () => {
    const view = mount("![[pic.png]]");
    focusAt(view, 0);
    expect(press(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(focused(view)).toBeNull();
    undo(view);
    expect(view.state.doc.toString()).toBe("![[pic.png]]");

    focusAt(view, 0);
    expect(press(view, "Delete")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    view.destroy();
  });

  it("copies and cuts the exact raw span from object focus", () => {
    const view = mount("![[pic.png]]");
    focusAt(view, 0);

    const fireClipboard = (type: "copy" | "cut") => {
      const data: Record<string, string> = {};
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          setData: (fmt: string, text: string) => {
            data[fmt] = text;
          },
        },
      });
      view.contentDOM.dispatchEvent(event);
      return { event, data };
    };

    const copy = fireClipboard("copy");
    expect(copy.data["text/plain"]).toBe("![[pic.png]]");
    expect(copy.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("![[pic.png]]");

    const cut = fireClipboard("cut");
    expect(cut.data["text/plain"]).toBe("![[pic.png]]");
    expect(cut.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(focused(view)).toBeNull();
    view.destroy();
  });

  it("does not resize remote-image chips", () => {
    const view = mount("![](https://example.com/a.png)");
    focusAt(view, 0);
    expect(press(view, "+")).toBe(false);
    expect(press(view, "-")).toBe(false);
    expect(press(view, "0")).toBe(false);
    view.destroy();
  });
});
