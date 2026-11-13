import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Compartment,
  EditorState,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import {
  calloutRawField,
  clearCalloutRaw,
  isCalloutRaw,
  setCalloutRaw,
} from "../../src/preview/callout-raw";
import { calloutRingBox } from "../../src/preview/callout-chrome";
import { enclosingCallout } from "../../src/preview/callouts";
import { renderModeFacet } from "../../src/preview/render-mode";
import { setMermaidVaultTrust } from "../../src/block-widgets/mermaid-widget";
import type { EditorConfig } from "../../src/types";

/**
 * Hierarchical source ownership for callouts and the widgets nested in them.
 *
 * A callout is line-decorated, so nested math/table/diagram blocks are real CM
 * widgets with their own `</>` chip. The nearest owner wins: the nested widget
 * inside its own area, the callout on its native lines. The callout chip
 * toggles the whole callout range; raw source closes when the caret leaves it,
 * on Escape, and is never applied outside live mode.
 */

const dummyConfig: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
};

function mount(doc: string, anchor = 0, extra: Extension[] = []) {
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: [...createEditorExtensions(dummyConfig), ...extra],
  });
  const view = new EditorView({ state });
  document.body.appendChild(view.dom);
  return view;
}

function hover(el: Element): void {
  el.dispatchEvent(
    new MouseEvent("mousemove", { bubbles: true, clientX: 0, clientY: 0 }),
  );
}

function clickChip(el: Element): void {
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
}

function teardown(view: EditorView): void {
  view.destroy();
  view.dom.remove();
}

beforeEach(() => {
  // Mermaid renders a trust banner (and no source chip) in an untrusted vault.
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => void store.clear(),
  });
  setMermaidVaultTrust(true);
});

afterEach(() => {
  setMermaidVaultTrust(false);
  vi.unstubAllGlobals();
});

describe("callout source ownership", () => {
  it("hides nested widget chips behind the callout chip", () => {
    const doc =
      "> [!note] Nested\n> $$x^2$$\n>\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n>\n> ```mermaid\n> graph TD\n> A-->B\n> ```\n\nafter";
    const view = mount(doc, doc.indexOf("after"));

    const mathChip = view.dom.querySelector(
      ".cm-math-block.cm-callout-widget .cm-code-btn-toggle",
    );
    const tableChip = view.dom.querySelector(
      ".cm-table-block.cm-callout-widget .cm-code-btn-toggle",
    );
    const mermaidChip = view.dom.querySelector(
      ".cm-mermaid-container.cm-callout-widget .cm-code-btn-toggle",
    );
    expect(mathChip).not.toBeNull();
    expect(tableChip).not.toBeNull();
    expect(mermaidChip).not.toBeNull();
    // One source control per rendered container: the callout owns it.
    expect(getComputedStyle(mathChip!).display).toBe("none");
    expect(getComputedStyle(tableChip!).display).toBe("none");
    expect(getComputedStyle(mermaidChip!).display).toBe("none");
    teardown(view);
  });

  it("shows the callout chip over both native lines and nested widgets", () => {
    const doc = "> [!note] Formula\n> body text\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));

    const math = view.dom.querySelector(".cm-math-block.cm-callout-widget");
    expect(math).not.toBeNull();
    hover(math!);
    expect(view.dom.querySelector(".cm-callout-hover-ring")).not.toBeNull();
    expect(view.dom.querySelector(".cm-callout-source")).not.toBeNull();
    expect(
      getComputedStyle(
        math!.querySelector<HTMLElement>(".cm-code-btn-toggle")!,
      ).display,
    ).toBe("none");

    hover(view.dom.querySelector(".cm-line.cm-callout")!);
    expect(view.dom.querySelector(".cm-callout-hover-ring")).not.toBeNull();
    expect(view.dom.querySelector(".cm-callout-source")).not.toBeNull();
    teardown(view);
  });

  it("renders the header again when source mode is toggled off", () => {
    const doc = "> [!tip] Title\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    hover(view.dom.querySelector(".cm-line.cm-callout")!);
    clickChip(view.dom.querySelector(".cm-callout-source")!);
    expect(view.dom.querySelector(".cm-callout-raw")).not.toBeNull();

    hover(view.dom.querySelector(".cm-line.cm-callout")!);
    clickChip(view.dom.querySelector(".cm-callout-source")!);
    expect(view.dom.querySelector(".cm-callout-raw")).toBeNull();
    expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    teardown(view);
  });

  it("lets an open completion popup own Escape", () => {
    const doc = "> [!tip] Title\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const info = enclosingCallout(view.state, doc.indexOf("> [!tip]"))!;
    view.dispatch({
      effects: setCalloutRaw.of(info),
      selection: { anchor: info.from },
    });
    const popup = document.createElement("div");
    popup.className = "cm-tooltip-autocomplete";
    document.body.appendChild(popup);
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(isCalloutRaw(view.state, info.from)).toBe(true);
    popup.remove();
    teardown(view);
  });

  it("renders the entire callout — header, math, table, fence — in raw mode", () => {
    const doc =
      "> [!tip] Whole\n> intro\n> $$x^2$$\n>\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n>\n> ```mermaid\n> graph TD\n> A-->B\n> ```\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(view.dom.querySelector(".cm-table-block")).not.toBeNull();
    expect(view.dom.querySelector(".cm-mermaid-container")).not.toBeNull();

    const info = enclosingCallout(view.state, doc.indexOf("> [!tip]"))!;
    view.dispatch({ effects: setCalloutRaw.of(info) });

    expect(view.dom.querySelector(".cm-callout-header")).toBeNull();
    expect(view.dom.querySelector(".cm-math-block")).toBeNull();
    expect(view.dom.querySelector(".cm-table-block")).toBeNull();
    expect(view.dom.querySelector(".cm-mermaid-container")).toBeNull();
    const text = view.dom.textContent ?? "";
    expect(text).toContain("[!tip] Whole");
    expect(text).toContain("$$x^2$$");
    expect(text).toContain("|---|");
    expect(text).toContain("```mermaid");
    teardown(view);
  });

  it("never applies raw source or shows chrome in reading mode", () => {
    const doc = "> [!note] Title\n> $$x^2$$\n\nafter";
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.indexOf("after") },
      extensions: [
        ...createEditorExtensions(dummyConfig),
        renderModeFacet.of("reading"),
      ],
    });
    const view = new EditorView({ state });
    document.body.appendChild(view.dom);

    const info = enclosingCallout(view.state, doc.indexOf("> [!note]"))!;
    view.dispatch({ effects: setCalloutRaw.of(info) });
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(view.dom.querySelector(".cm-line.cm-callout-raw")).toBeNull();

    hover(view.dom.querySelector(".cm-line.cm-callout")!);
    expect(view.dom.querySelector(".cm-callout-hover-ring")).toBeNull();
    teardown(view);
  });

  it("suppresses a nested widget's own hover box without hiding its chip", () => {
    const doc = "> [!note] T\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const math = view.dom.querySelector(".cm-math-block.cm-callout-widget");
    expect(math).not.toBeNull();

    const rule = [...document.styleSheets]
      .flatMap((sheet) => {
        try {
          return [...sheet.cssRules];
        } catch {
          return [];
        }
      })
      .find(
        (candidate): candidate is CSSStyleRule =>
          candidate instanceof CSSStyleRule &&
          candidate.selectorText.includes("cm-callout-widget:hover") &&
          candidate.style.boxShadow === "none",
      );
    expect(rule).toBeDefined();
    // Strip the hover state: jsdom has no :hover, but the selector must still
    // match the widget's ancestor chain (the dead `.cm-editor` prefix did not).
    expect(math!.matches(rule!.selectorText.replace(/:hover/g, ""))).toBe(true);
    teardown(view);
  });

  it("drops a raw range once its header is no longer a callout", () => {
    const doc = "> [!tip] Title\n> body\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const info = enclosingCallout(view.state, doc.indexOf("> [!tip]"))!;
    view.dispatch({
      effects: setCalloutRaw.of(info),
      selection: { anchor: info.from },
    });
    expect(view.state.field(calloutRawField).length).toBe(1);

    const line = view.state.doc.lineAt(info.from);
    view.dispatch({ changes: { from: line.from, to: line.to, insert: "plain" } });
    expect(view.state.field(calloutRawField)).toEqual([]);
    teardown(view);
  });

  it("drops raw source when the surface switches from live to reading", () => {
    const doc = "> [!note] Title\n> $$x^2$$\n\nafter";
    const mode = new Compartment();
    const view = mount(doc, doc.indexOf("after"), [mode.of([])]);

    const info = enclosingCallout(view.state, doc.indexOf("> [!note]"))!;
    view.dispatch({
      effects: setCalloutRaw.of(info),
      selection: { anchor: info.from },
    });
    expect(view.dom.querySelector(".cm-math-block")).toBeNull();

    view.dispatch({ effects: mode.reconfigure(renderModeFacet.of("reading")) });
    expect(view.state.field(calloutRawField)).toEqual([]);
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(view.dom.textContent).not.toContain("$$x^2$$");
    teardown(view);
  });

  it("moves the caret into the callout on toggle and closes raw when it leaves", () => {
    const doc = "> [!tip] Title\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const info = enclosingCallout(view.state, doc.indexOf("> [!tip]"))!;

    hover(view.dom.querySelector(".cm-line.cm-callout")!);
    clickChip(view.dom.querySelector(".cm-callout-source")!);

    const head = view.state.selection.main.head;
    expect(head).toBeGreaterThanOrEqual(info.from);
    expect(head).toBeLessThanOrEqual(info.to);
    expect(isCalloutRaw(view.state, info.from)).toBe(true);
    expect(view.dom.textContent).toContain("$$x^2$$");

    // A caret inside keeps raw source alive.
    view.dispatch({ selection: { anchor: info.from + 2 } });
    expect(isCalloutRaw(view.state, info.from)).toBe(true);

    // A selection outside the owner returns the callout to rendered markdown.
    view.dispatch({ selection: { anchor: doc.indexOf("after") } });
    expect(isCalloutRaw(view.state, info.from)).toBe(false);
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    teardown(view);
  });

  it("closes raw source on Escape only from inside the raw callout", () => {
    const doc = "> [!tip] Title\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const info = enclosingCallout(view.state, doc.indexOf("> [!tip]"))!;

    // Outside: Escape is not ours.
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(view.dom.querySelector(".cm-callout-hover-ring")).toBeNull();

    view.dispatch({
      effects: setCalloutRaw.of(info),
      selection: { anchor: info.from },
    });
    expect(isCalloutRaw(view.state, info.from)).toBe(true);

    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(isCalloutRaw(view.state, info.from)).toBe(false);
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    teardown(view);
  });

  it("gives the outermost callout the only chip for a nested subtree", () => {
    const doc =
      "> [!note] Outer\n> outer-only text\n> > [!tip] Inner\n> > $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const outer = enclosingCallout(view.state, doc.indexOf("> [!note]"))!;
    const inner = enclosingCallout(view.state, doc.indexOf("[!tip] Inner"))!;
    expect(outer.from).toBeLessThan(inner.from);
    expect(inner.to).toBeLessThanOrEqual(outer.to);

    const lines = Array.from(view.dom.querySelectorAll<HTMLElement>(".cm-line"));
    const outerOnly = lines.find((line) =>
      line.textContent?.includes("outer-only"),
    )!;
    hover(outerOnly);
    expect(view.dom.querySelector(".cm-callout-hover-ring")).not.toBeNull();

    // Hovering the inner callout still shows the outer callout's chip.
    const innerLine = lines.find((line) =>
      line.classList.contains(`cm-callout-tip`),
    )!;
    hover(innerLine);
    clickChip(view.dom.querySelector(".cm-callout-source")!);
    expect(view.state.field(calloutRawField)).toEqual([
      { from: outer.from, to: outer.to },
    ]);
    expect(isCalloutRaw(view.state, inner.from)).toBe(true);

    // The outer raw range covers the whole subtree, including the inner one…
    expect(view.dom.textContent).toContain("[!tip] Inner");
    expect(view.dom.querySelector(".cm-math-block")).toBeNull();

    // …and closing it leaves no nested raw state behind.
    view.dispatch({ effects: clearCalloutRaw.of(outer) });
    expect(view.state.field(calloutRawField)).toEqual([]);
    expect(view.dom.textContent).toContain("Inner");
    expect(view.dom.querySelectorAll(".cm-line.cm-callout-raw")).toHaveLength(0);
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    teardown(view);
  });

  it("leaves flat blockquotes and top-level widgets with their own chip", () => {
    const quotedDoc = "> quoted math\n> $$x^2$$\n\nafter";
    const quoted = mount(quotedDoc, quotedDoc.indexOf("after"));
    const quotedChip = quoted.dom.querySelector<HTMLElement>(
      ".cm-math-block .cm-code-btn-toggle",
    );
    expect(quotedChip).not.toBeNull();
    expect(getComputedStyle(quotedChip!).display).not.toBe("none");
    hover(quoted.dom.querySelector(".cm-line")!);
    expect(quoted.dom.querySelector(".cm-callout-hover-ring")).toBeNull();
    teardown(quoted);

    const topDoc = "$$y^2$$\n\nafter";
    const topLevel = mount(topDoc, topDoc.indexOf("after"));
    const topChip = topLevel.dom.querySelector<HTMLElement>(
      ".cm-math-block .cm-code-btn-toggle",
    );
    expect(topChip).not.toBeNull();
    expect(getComputedStyle(topChip!).display).not.toBe("none");
    teardown(topLevel);
  });
});

describe("callout ring geometry", () => {
  function fakeLine(top: number, bottom: number): HTMLElement {
    const el = document.createElement("div");
    el.className = "cm-line";
    el.getBoundingClientRect = () =>
      ({
        top,
        bottom,
        left: 0,
        right: 200,
        width: 200,
        height: bottom - top,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
    return el;
  }

  function fakeView(
    viewport: { from: number; to: number },
    lineAt: (pos: number) => HTMLElement,
  ): EditorView {
    return {
      viewport,
      domAtPos: (pos: number) => ({ node: lineAt(pos), offset: 0 }),
      dom: {
        getBoundingClientRect: () =>
          ({
            top: 100,
            bottom: 500,
            left: 0,
            right: 600,
            width: 600,
            height: 400,
            x: 0,
            y: 100,
            toJSON: () => ({}),
          }) as DOMRect,
      },
    } as unknown as EditorView;
  }

  it("clamps a tall callout's ring to the visible lines", () => {
    const header = fakeLine(-400, -380);
    const middle = fakeLine(120, 140);
    const last = fakeLine(400, 420);
    const view = fakeView({ from: 100, to: 900 }, (pos) =>
      pos < 100 ? header : pos < 800 ? middle : last,
    );

    const box = calloutRingBox(
      view,
      { from: 10, to: 1000, canonical: "note" },
      500,
    );
    // The offscreen header must not be measured; the ring starts at the first
    // rendered line and ends at the last, inside the editor box.
    expect(box).toEqual({ left: 0, top: 20, width: 200, height: 300 });
  });

  it("falls back to the hovered line when the first line has no DOM", () => {
    const detached = document.createElement("span");
    const hovered = fakeLine(120, 140);
    const view = fakeView({ from: 100, to: 150 }, (pos) =>
      pos < 110 ? detached : hovered,
    );

    const box = calloutRingBox(
      view,
      { from: 10, to: 400, canonical: "note" },
      120,
    );
    expect(box).toEqual({ left: 0, top: 20, width: 200, height: 20 });
  });

  it("reports no ring when the callout is outside the rendered viewport", () => {
    const line = fakeLine(120, 140);
    const view = fakeView({ from: 500, to: 900 }, () => line);
    expect(
      calloutRingBox(view, { from: 10, to: 100, canonical: "note" }, 10),
    ).toBeNull();
  });
});
