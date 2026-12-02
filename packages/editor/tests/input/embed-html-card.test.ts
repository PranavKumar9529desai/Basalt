import { describe, expect, it, vi } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions, readingExtensions } from "../../src";
import { isHtmlWidgetTarget } from "../../src/preview/html-card";
import { rebuildPreview } from "../../src/preview/live-preview";
import { focusPreview } from "../_helpers/keymap-harness";

/** The embed card is a tree-derived widget; publish a full tree before the
 *  DOM assertions so a partial create-time parse can't hide the card. */
function forceCompleteParse(view: EditorView): void {
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
  view.dispatch({ effects: rebuildPreview.of(null) });
}

/** Mount a reading-mode view: the media plugin plus the two facets it reads. */
function mountReading(
  doc: string,
  options: {
    resolveAsset?: (target: string) => string | null;
    onOpenLink?: (target: string) => void;
    selection?: number;
  } = {},
): { view: EditorView; parent: HTMLElement } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: options.selection ?? doc.length },
      extensions: readingExtensions({
        resolveAsset: options.resolveAsset,
        onOpenLink: options.onOpenLink,
      }),
    }),
    parent,
  });
  forceCompleteParse(view);
  return { view, parent };
}

describe("isHtmlWidgetTarget", () => {
  it("matches html assets only", () => {
    expect(isHtmlWidgetTarget("widget.html")).toBe(true);
    expect(isHtmlWidgetTarget("notes/WIDGET.HTML")).toBe(true);
    expect(isHtmlWidgetTarget("widget.md")).toBe(false);
    expect(isHtmlWidgetTarget("chart.svg")).toBe(false);
    expect(isHtmlWidgetTarget("html")).toBe(false);
  });
});

describe("html widget card — reading mode", () => {
  it("renders a card, never an iframe or media element", () => {
    const resolveAsset = vi.fn(() => "asset://localhost/vault/widget.html");
    const { view, parent } = mountReading("![[widget.html|Chart demo]]", {
      resolveAsset,
    });

    const card = view.dom.querySelector(".cm-embed-html-card");
    expect(card).not.toBeNull();
    expect(card?.querySelector(".cm-embed-html-kind")?.textContent).toBe(
      "HTML",
    );
    expect(card?.querySelector(".cm-embed-html-title")?.textContent).toBe(
      "Chart demo",
    );
    expect(card?.querySelector(".cm-embed-html-action")?.textContent).toBe(
      "Open",
    );
    expect(card?.querySelector("iframe")).toBeNull();
    expect(view.dom.querySelector("iframe")).toBeNull();
    expect(view.dom.querySelector(".cm-embed-media")).toBeNull();

    // The card never asks the resolver for a URL: `html` has no `asset://`.
    expect(resolveAsset).not.toHaveBeenCalled();

    view.destroy();
    parent.remove();
  });

  it("shows the declared size and falls back to the filename for the title", () => {
    const { view, parent } = mountReading("![[widget.html|Demo|400x300]]", {
      resolveAsset: () => null,
    });
    const card = view.dom.querySelector(".cm-embed-html-card");
    expect(card?.querySelector(".cm-embed-html-size")?.textContent).toBe(
      "400 × 300",
    );
    expect(card?.querySelector(".cm-embed-html-title")?.textContent).toBe(
      "Demo",
    );

    view.destroy();
    parent.remove();

    const bare = mountReading("![[notes/widget.html]]", {
      resolveAsset: () => null,
    });
    expect(
      bare.view.dom.querySelector(".cm-embed-html-title")?.textContent,
    ).toBe("widget.html");
    expect(
      bare.view.dom.querySelector<HTMLElement>(".cm-embed-html-size")?.hidden,
    ).toBe(true);

    bare.view.destroy();
    bare.parent.remove();
  });

  it("routes the single action through the open-file facet", () => {
    const onOpenLink = vi.fn();
    const { view, parent } = mountReading("![[widget.html]]", {
      resolveAsset: () => null,
      onOpenLink,
    });

    const action = view.dom.querySelector<HTMLButtonElement>(
      ".cm-embed-html-action",
    );
    expect(action).not.toBeNull();
    action?.click();

    // The vault-relative target, not a URL: the leaf mints `widget://` itself.
    expect(onOpenLink).toHaveBeenCalledTimes(1);
    expect(onOpenLink).toHaveBeenCalledWith("widget.html");

    view.destroy();
    parent.remove();
  });
});

describe("html widget card — live preview", () => {
  it("shows the card off the caret and reveals the raw wikilink on it", () => {
    const resolveAsset = vi.fn(() => "asset://localhost/vault/widget.html");
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const view = new EditorView({
      state: EditorState.create({
        doc: "![[widget.html|Demo]]\n\nSome text below",
        selection: { anchor: 25 },
        extensions: [
          createEditorExtensions({
            resolveAsset,
            onOpenLink: () => undefined,
          }),
        ],
      }),
      parent,
    });
    forceCompleteParse(view);

    const card = view.dom.querySelector(".cm-embed-html-card");
    expect(card).not.toBeNull();
    expect(card?.querySelector(".cm-embed-html-title")?.textContent).toBe(
      "Demo",
    );
    expect(view.dom.querySelector("iframe")).toBeNull();
    expect(resolveAsset).not.toHaveBeenCalled();

    // Cursor-aware reveal: parking the caret on the embed's line drops the
    // card and paints the raw source. The reveal is focus-gated, and a jsdom
    // view never receives a real focus event — dispatch the same effect
    // `EditorView.focusChangeEffect` would.
    focusPreview(view);
    view.dispatch({ selection: { anchor: 5 } });
    expect(view.dom.querySelector(".cm-embed-html-card")).toBeNull();
    expect(view.state.doc.sliceString(0, 21)).toBe("![[widget.html|Demo]]");

    view.destroy();
    parent.remove();
  });
});
