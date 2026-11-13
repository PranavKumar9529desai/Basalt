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
  body: text,
  info: "",
  from,
  to: from + text.length,
  mode: "live" as const,
  raw: false,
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

  it("does not replace when cursor is on the same line (live mode reveal)", () => {
    const { ctx } = makeContext("Line 1: $E=mc^2$\nLine 2: other", {
      headPos: 2,
    }); // cursor on line 1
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

  it("emits no replace when the caret is inside the math span", () => {
    const doc = "$$E = mc^2$$\n\nSome text";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [defineBlockWidget(mathBlockSpec)],
      selection: 3,
    });

    const preview = buildPreviewState(fixture.state, false);
    let found = false;
    preview.decorations.between(0, doc.length, (_from, _to, deco) => {
      const widget = (
        deco.spec as { widget?: { descriptor?: { specId?: string } } }
      ).widget;
      if (widget?.descriptor?.specId === "math-block") found = true;
    });
    expect(found).toBe(false);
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
