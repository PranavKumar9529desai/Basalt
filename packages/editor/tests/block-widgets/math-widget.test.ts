import { describe, expect, it, vi, beforeEach } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import katex from "katex";
import {
  mathBlockSpec,
  MathInlineWidget,
  handleInlineMathNode,
} from "../../src/block-widgets/math-widget";
import {
  clearMathCache,
  renderMath,
  finishRenderMath,
  loadMathJax,
} from "../../src/math/engine";
import { defineBlockWidget } from "../../src/block-widgets/registry";
import { buildPreviewState } from "../../src/preview/collector";
import { setPreviewFocus } from "../../src/preview/live-preview";
import { testMarkdownFixture } from "../_helpers/test-fixture";
import { makeContext, makeUnfocusedContext } from "../_helpers/mock-context";
import { makeCollector } from "../_helpers";
import type { SyntaxNodeRef } from "@lezer/common";

vi.mock("katex", () => ({
  default: {
    renderToString: vi.fn((latex: string, opts?: { displayMode?: boolean }) => {
      const mode = opts?.displayMode ? "display" : "inline";
      return `<span class="katex-${mode}">${latex}</span>`;
    }),
  },
}));

function mockNode(name: string, from: number, to: number): SyntaxNodeRef {
  return {
    from,
    to,
    type: { name } as SyntaxNodeRef["type"],
    node: {} as unknown as SyntaxNodeRef["node"],
  } as SyntaxNodeRef;
}

const probe = (node: string) => ({
  node,
  info: "",
  bodyLength: 0,
  raw: false,
});

const source = (text: string, from = 0) => ({
  text,
  content: text,
  prefix: "",
  body: text,
  info: "",
  from,
  to: from + text.length,
  mode: "live" as const,
  raw: false,
  revealed: false,
  write: (content: string) => content,
});

interface MathJaxShim {
  tex2chtml?: (...args: unknown[]) => unknown;
  chtmlStylesheet?: () => HTMLStyleElement;
  startup?: { typeset: boolean };
  options?: { menuOptions: { settings: { renderer: string } } };
}

const mathJaxWindow = window as unknown as { MathJax?: MathJaxShim };

describe("mathBlockSpec", () => {
  beforeEach(() => {
    clearMathCache();
    vi.clearAllMocks();
  });

  it("claims only BlockMath nodes", () => {
    expect(mathBlockSpec.claim(probe("BlockMath"))).toBe(true);
    expect(mathBlockSpec.claim(probe("InlineMath"))).toBe(false);
    expect(mathBlockSpec.claim(probe("Paragraph"))).toBe(false);
  });

  it("declares a non-unknown height and explicit event ownership", () => {
    expect(mathBlockSpec.height(source("$$x$$"))).toBeGreaterThan(0);
    expect(mathBlockSpec.events).toBe("editor");
  });

  it("returns full span and a fetch request keyed by latex", () => {
    expect(mathBlockSpec.span!(source("$$E = mc^2$$"))).toEqual({
      from: 0,
      to: 12,
    });
    const request = mathBlockSpec.fetch!(source("$$E = mc^2$$"), {});
    expect(request?.key).toBe("math-block:E = mc^2");
  });

  it("still produces a request for empty delimiters (mounts idle-safe)", async () => {
    const request = mathBlockSpec.fetch!(source("$$$$"), {});
    expect(request?.key).toBe("math-block:");
    await expect(request!.load(new AbortController().signal)).resolves.toBe("");
  });
});

describe("MathBlockWidget DOM", () => {
  beforeEach(() => {
    clearMathCache();
  });

  function mountedWidget(doc: string) {
    const state = testMarkdownFixture(`${doc}\n\ntail`, {
      renderMode: "live",
      selection: doc.length + 2,
      extensions: [defineBlockWidget(mathBlockSpec)],
    }).state;
    const view = new EditorView({ state });
    const preview = buildPreviewState(state, false);
    let widget: { toDOM: (v: EditorView) => HTMLElement } | null = null;
    preview.decorations.between(0, state.doc.length, (_f, _t, deco) => {
      const candidate = (deco.spec as { widget?: { toDOM?: unknown } }).widget;
      if (candidate?.toDOM) {
        widget = candidate as { toDOM: (v: EditorView) => HTMLElement };
      }
    });
    expect(widget).not.toBeNull();
    return { view, container: widget!.toDOM(view) };
  }

  it("escapes KaTeX errors before rendering them", async () => {
    vi.mocked(katex.renderToString).mockImplementationOnce(() => {
      throw new Error("<img src=x onerror=alert(1)>");
    });
    const { view, container } = mountedWidget("$$x = 1$$");
    document.body.appendChild(container);
    await vi.waitFor(() => {
      expect(container.querySelector(".cm-math-error")).not.toBeNull();
    });
    expect(container.querySelector(".cm-math-error")?.textContent).toContain(
      "<img src=x onerror=alert(1)>",
    );
    expect(container.querySelector("img")).toBeNull();
    container.remove();
    view.destroy();
  });

  it("renders container and updates with KaTeX HTML", async () => {
    const { view, container } = mountedWidget("$$x = 1$$");
    document.body.appendChild(container);
    await vi.waitFor(() => {
      expect(container.querySelector(".katex-display")).not.toBeNull();
    });
    container.remove();
    view.destroy();
  });
});

describe("math beside-source preview", () => {
  beforeEach(() => {
    clearMathCache();
  });

  interface Point {
    from: number;
    to: number;
    widget: {
      descriptor: {
        specId: string;
        key: string;
        source: { revealed: boolean; from: number; to: number };
      };
      toDOM(view: EditorView): HTMLElement;
      updateDOM(dom: HTMLElement, view: EditorView): boolean;
    };
    block: boolean;
  }

  function build(
    doc: string,
    selection: number,
    opts: { hasFocus?: boolean; mode?: "live" | "reading" } = {},
  ): { state: EditorState; points: Point[]; replaces: string[] } {
    const state = testMarkdownFixture(doc, {
      renderMode: opts.mode ?? "live",
      extensions: [defineBlockWidget(mathBlockSpec)],
      selection,
    }).state;
    const preview = buildPreviewState(state, opts.hasFocus ?? true);
    const points: Point[] = [];
    const replaces: string[] = [];
    preview.decorations.between(0, state.doc.length, (from, to, deco) => {
      // `Decoration.spec` is `any` in @codemirror/view; narrow before use.
      const widget = deco.spec.widget;
      if (!widget) return;
      const descriptor = widget.descriptor as Point["widget"]["descriptor"];
      if (descriptor?.source?.revealed) {
        points.push({ from, to, widget, block: deco.spec.block === true });
      } else if (from < to) {
        replaces.push(descriptor?.specId ?? "unknown");
      }
    });
    return { state, points, replaces };
  }

  it("keeps the rendered equation below the source while the caret is inside", () => {
    const doc = "$$E = mc^2$$\n\ntail";
    const { points, replaces } = build(doc, 3);
    expect(replaces).toEqual([]);
    expect(points).toHaveLength(1);
    // End of the closing-delimiter line, rendered as its own line.
    expect(points[0].from).toBe(points[0].to);
    expect(points[0].from).toBe(doc.indexOf("\n"));
    expect(points[0].block).toBe(true);
    expect(points[0].widget.descriptor.key).toBe("math-block:E = mc^2");
    expect(points[0].widget.descriptor.source.revealed).toBe(true);
  });

  it("keeps the preview after a multi-line block's closing delimiter", () => {
    const doc = "$$\n\\int x\\,dx\n$$\n\ntail";
    const { points } = build(doc, doc.indexOf("\\int") + 1);
    expect(points).toHaveLength(1);
    expect(points[0].from).toBe(doc.indexOf("\n\ntail"));
    expect(points[0].block).toBe(true);
  });

  it("emits no preview for a block that shares its line with text", () => {
    const doc = "text $$x$$\n\ntail";
    const { points, replaces } = build(doc, doc.indexOf("$x$") + 2);
    expect(points).toEqual([]);
    expect(replaces).toEqual([]);
  });

  it("previews math inside a blockquote once the container prefix is stripped", () => {
    const doc = "> $$x = 1$$\n\ntail";
    const { points } = build(doc, doc.indexOf("x = 1"));
    expect(points).toHaveLength(1);
    expect(points[0].block).toBe(true);
    expect(points[0].from).toBe(doc.indexOf("\n"));
  });

  it("collapses to the rendered block when the editor is not focused", () => {
    const doc = "$$E = mc^2$$\n\ntail";
    const { points, replaces } = build(doc, 3, { hasFocus: false });
    expect(points).toEqual([]);
    expect(replaces).toEqual(["math-block"]);
  });

  it("emits no preview for empty delimiters or in reading mode", () => {
    expect(build("$$$$\n\ntail", 2).points).toEqual([]);
    expect(build("$$E = mc^2$$\n\ntail", 3, { mode: "reading" }).points).toEqual(
      [],
    );
  });

  it("mounts without a reveal chip and hidden from screen readers", () => {
    const doc = "$$E = mc^2$$\n\ntail";
    const { state, points } = build(doc, 3);
    const view = new EditorView({ state });
    const el = points[0].widget.toDOM(view);
    const content = el.firstElementChild as HTMLElement;
    expect(content.getAttribute("aria-hidden")).toBe("true");
    expect(content.querySelector(".cm-code-btn-toggle")).toBeNull();
    expect(content.querySelector(".cm-math-content")).not.toBeNull();
    view.destroy();
  });

  it("selects the LaTeX body when the preview is clicked", () => {
    const doc = "$$E = mc^2$$\n\ntail";
    const { state, points } = build(doc, 3);
    const view = new EditorView({ state });
    const el = points[0].widget.toDOM(view);
    el.firstElementChild!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0 }),
    );
    const selection = view.state.selection.main;
    // `$$` excluded: 2..10, anchor at the end so typing rewrites the body.
    expect(selection.from).toBe(2);
    expect(selection.to).toBe(10);
    expect(selection.anchor).toBe(10);
    expect(selection.head).toBe(2);
    view.destroy();
  });

  it("repaints the same preview DOM when the equation changes", async () => {
    const before = build("$$E = mc^2$$\n\ntail", 3);
    const view = new EditorView({ state: before.state });
    const el = before.points[0].widget.toDOM(view);
    const content = el.querySelector<HTMLElement>(".cm-math-content");
    expect(content).not.toBeNull();
    await vi.waitFor(() => {
      expect(content!.innerHTML).not.toContain("cm-math-loading");
    });
    const firstHtml = content!.innerHTML;

    const after = build("$$E = mc^3$$\n\ntail", 3);
    expect(after.points[0].widget.descriptor.key).toBe("math-block:E = mc^3");
    expect(after.points[0].widget.updateDOM(el, view)).toBe(true);
    // Same element reused: the equation is patched, not rebuilt from the root.
    expect(el.querySelector(".cm-math-content")).toBe(content);
    await vi.waitFor(() => {
      expect(content!.innerHTML).not.toBe(firstHtml);
    });
    view.destroy();
  });

  it("keeps click selection aligned across a whitespace-only edit", () => {
    const before = build("$$E = mc^2$$\n\ntail", 3);
    const view = new EditorView({ state: before.state });
    const el = before.points[0].widget.toDOM(view);
    const after = build("$$\nE = mc^2\n$$\n\ntail", 5);
    // Same trimmed LaTeX key, different raw text: the preview must still adopt
    // the DOM so its click span follows the moved equation body.
    expect(after.points[0].widget.updateDOM(el, view)).toBe(true);
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(view.state.selection.main.from).toBe(3);
    expect(view.state.selection.main.to).toBe(11);
    view.destroy();
  });

  it("declares the content span without delimiters", () => {
    const contentSpan = mathBlockSpec.contentSpan!;
    expect(contentSpan(source("$$E=mc^2$$"))).toEqual({ from: 2, to: 8 });
    expect(contentSpan(source("$$\n\\int x\n$$"))).toEqual({ from: 3, to: 9 });
    expect(contentSpan(source("$$\r\n\\int x\r\n$$"))).toEqual({
      from: 4,
      to: 10,
    });
    expect(contentSpan(source("$$$$"))).toBeNull();
  });

  it("mounts the preview in a live editor and drops it when the caret leaves", async () => {
    const doc = "$$E = mc^2$$\n\ntail";
    const state = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(mathBlockSpec)],
      selection: 3,
    }).state;
    const view = new EditorView({ state, parent: document.body });
    try {
      // The fixture is state-only; the field records focus through an effect.
      view.dispatch({ effects: setPreviewFocus.of(true) });
      await vi.waitFor(() => {
        expect(
          view.dom.querySelector('.cm-math-block[aria-hidden="true"]'),
        ).not.toBeNull();
      });

      const previewEl = view.dom.querySelector<HTMLElement>(
        '.cm-math-block[aria-hidden="true"]',
      )!;
      previewEl.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, button: 0 }),
      );
      expect(view.state.selection.main.from).toBe(2);
      expect(view.state.selection.main.to).toBe(10);

      view.dispatch({ selection: { anchor: doc.length } });
      await vi.waitFor(() => {
        expect(
          view.dom.querySelector('.cm-math-block[aria-hidden="true"]'),
        ).toBeNull();
        expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
      });
    } finally {
      view.destroy();
    }
  });
});

describe("handleInlineMathNode", () => {
  beforeEach(() => {
    clearMathCache();
  });

  it("adds a replace decoration when cursor is on a different line", () => {
    const { ctx } = makeContext("Line 1: $E=mc^2$\nLine 2: other", {
      headPos: 20,
    }); // cursor on line 2
    const collector = makeCollector();

    const handled = handleInlineMathNode(
      mockNode("InlineMath", 8, 16),
      ctx,
      collector,
    );
    expect(handled).toBe(true);
    expect(collector.replaces).toHaveLength(1);
    expect(collector.replaces[0].from).toBe(8);
    expect(collector.replaces[0].to).toBe(16);
    expect(
      (collector.replaces[0].widget as { constructor: { name: string } })
        .constructor.name,
    ).toBe("MathInlineWidget");
  });

  it("replaces when the cursor is elsewhere on the same line (span-granular reveal)", () => {
    const { ctx } = makeContext("Line 1: $E=mc^2$\nLine 2: other", {
      headPos: 2,
    }); // cursor on line 1, outside the math span 8..16
    const collector = makeCollector();

    const handled = handleInlineMathNode(
      mockNode("InlineMath", 8, 16),
      ctx,
      collector,
    );
    expect(handled).toBe(true);
    expect(collector.replaces).toHaveLength(1);
  });

  it("does not replace when the cursor touches the math span", () => {
    const { ctx } = makeContext("Line 1: $E=mc^2$\nLine 2: other", {
      headPos: 12,
    }); // cursor inside 8..16
    const collector = makeCollector();

    const handled = handleInlineMathNode(
      mockNode("InlineMath", 8, 16),
      ctx,
      collector,
    );
    expect(handled).toBe(false);
    expect(collector.replaces).toHaveLength(0);
  });

  it("always replaces in reading mode (unfocused/reading)", () => {
    const { ctx } = makeUnfocusedContext("Line 1: $E=mc^2$");
    const collector = makeCollector();

    const handled = handleInlineMathNode(
      mockNode("InlineMath", 8, 16),
      ctx,
      collector,
    );
    expect(handled).toBe(true);
    expect(collector.replaces).toHaveLength(1);
  });
});

describe("MathInlineWidget DOM", () => {
  beforeEach(() => {
    clearMathCache();
  });

  it("supports eq() comparison", () => {
    const w1 = new MathInlineWidget("a + b");
    const w2 = new MathInlineWidget("a + b");
    const w3 = new MathInlineWidget("a - b");

    expect(w1.eq(w2)).toBe(true);
    expect(w1.eq(w3)).toBe(false);
  });

  it("renders container and updates with inline KaTeX HTML", async () => {
    const widget = new MathInlineWidget("x + y");
    const mockView = new EditorView({ state: EditorState.create() });
    const span = widget.toDOM(mockView);
    document.body.appendChild(span);
    await vi.waitFor(() => {
      expect(span.querySelector(".katex-inline")).not.toBeNull();
    });
    span.remove();
    mockView.destroy();
  });
});

describe("integration in live preview", () => {
  it("creates a block-widget decoration for $$...$$ in live preview", () => {
    const doc = "$$E = mc^2$$\n\nSome text";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(mathBlockSpec)],
      selection: doc.length - 1,
    });

    const preview = buildPreviewState(fixture.state, false);
    let found = false;
    preview.decorations.between(0, doc.length, (_from, _to, deco) => {
      const widget = (
        deco.spec as { widget?: { descriptor?: { specId?: string } } }
      ).widget;
      if (widget?.descriptor?.specId === "math-block") found = true;
    });
    expect(found).toBe(true);
  });

  it("keeps the source raw and previews the equation while the caret is inside", () => {
    const doc = "$$E = mc^2$$\n\nSome text";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(mathBlockSpec)],
      selection: 3,
    });

    const preview = buildPreviewState(fixture.state, true);
    let replaced = false;
    let previewed = false;
    preview.decorations.between(0, doc.length, (from, to, deco) => {
      const widget = (
        deco.spec as {
          widget?: {
            descriptor?: { specId?: string; source?: { revealed?: boolean } };
          };
        }
      ).widget;
      if (widget?.descriptor?.specId !== "math-block") return;
      if (from < to) replaced = true;
      else if (widget.descriptor.source?.revealed) previewed = true;
    });
    expect(replaced).toBe(false);
    expect(previewed).toBe(true);
  });
});

describe("renderMath and finishRenderMath (MathJax debounced batching)", () => {
  beforeEach(() => {
    clearMathCache();
    vi.clearAllMocks();
    delete mathJaxWindow.MathJax;
  });

  it("renders math into DOM element with KaTeX fallback", async () => {
    const blockEl = renderMath("E = mc^2", true);
    expect(blockEl.tagName).toBe("DIV");
    expect(blockEl.className).toContain("math-block");

    const inlineEl = renderMath("x + y", false);
    expect(inlineEl.tagName).toBe("SPAN");
    expect(inlineEl.className).toContain("math-inline");
  });

  it("delegates to window.MathJax.tex2chtml when MathJax is present", () => {
    const mockChtml = document.createElement("mjx-container");
    mockChtml.className = "MathJax";
    const tex2chtml = vi.fn().mockReturnValue(mockChtml);
    mathJaxWindow.MathJax = {
      tex2chtml,
      chtmlStylesheet: vi.fn().mockReturnValue(document.createElement("style")),
    };

    const result = renderMath("\\int x dx", true);
    expect(tex2chtml).toHaveBeenCalledWith("\\int x dx", { display: true });
    expect(result).toBe(mockChtml);
  });

  it("batches multiple finishRenderMath calls with 100ms debounce guard", async () => {
    vi.useFakeTimers();
    try {
      let resolved = false;
      const p1 = finishRenderMath();
      p1.then(() => {
        resolved = true;
      });

      vi.advanceTimersByTime(50);
      expect(resolved).toBe(false);

      const p2 = finishRenderMath();
      expect(p1).toBe(p2);

      vi.advanceTimersByTime(60);
      expect(resolved).toBe(false);

      vi.advanceTimersByTime(40);
      await Promise.resolve();
      expect(resolved).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("injects and updates MathJax stylesheet in document.head upon flush", async () => {
    vi.useFakeTimers();
    try {
      const mockStyle = document.createElement("style");
      mockStyle.textContent = "mjx-c { font-family: MathJax; }";
      const chtmlStylesheet = vi.fn().mockReturnValue(mockStyle);

      mathJaxWindow.MathJax = {
        tex2chtml: vi.fn(),
        chtmlStylesheet,
      };

      const promise = finishRenderMath();
      vi.advanceTimersByTime(100);
      await promise;

      expect(chtmlStylesheet).toHaveBeenCalledTimes(1);
      expect(document.head.contains(mockStyle)).toBe(true);
      expect(mockStyle.dataset.change).toBe("1");

      const p2 = finishRenderMath();
      vi.advanceTimersByTime(100);
      await p2;
      expect(mockStyle.dataset.change).toBe("2");

      mockStyle.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("loadMathJax sets up default configuration", async () => {
    delete mathJaxWindow.MathJax;
    await loadMathJax();
    // A fresh read: the `delete` above narrows `mathJaxWindow.MathJax` to
    // `undefined`, hiding the instance `loadMathJax()` re-installed.
    const mathJax = (window as unknown as { MathJax?: MathJaxShim }).MathJax;
    expect(mathJax).toBeDefined();
    expect(mathJax?.startup?.typeset).toBe(false);
    expect(mathJax?.options?.menuOptions.settings.renderer).toBe("CHTML");
  });
});
