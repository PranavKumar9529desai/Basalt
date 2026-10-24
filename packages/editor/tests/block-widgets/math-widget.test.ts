import { describe, expect, it, vi, beforeEach } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import katex from "katex";
import {
  mathBlockSpec,
  MathInlineWidget,
  handleInlineMathNode,
  clearMathCache,
  renderMath,
  finishRenderMath,
  loadMathJax,
} from "../../src/block-widgets/math-widget";
import { registerBlockWidget } from "../../src/block-widgets/registry";
import { renderModeFacet } from "../../src/preview/render-mode";
import { buildPreviewState } from "../../src/preview/collector";
import { testMarkdownFixture } from "../_helpers/test-fixture";
import { makeContext, makeUnfocusedContext } from "../_helpers/mock-context";
import { makeCollector } from "../_helpers";
import type { SyntaxNodeRef } from "@lezer/common";
import { makeWidgetEnv } from "../_helpers/widget-env";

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
    node: {} as any,
  } as SyntaxNodeRef;
}

describe("mathBlockSpec", () => {
  beforeEach(() => {
    clearMathCache();
    vi.clearAllMocks();
  });

  describe("matches", () => {
    it("matches BlockMath nodes", () => {
      expect(mathBlockSpec.matches(mockNode("BlockMath", 0, 10))).toBe(true);
      expect(mathBlockSpec.matches(mockNode("InlineMath", 0, 10))).toBe(false);
      expect(mathBlockSpec.matches(mockNode("Paragraph", 0, 10))).toBe(false);
    });
  });

  describe("parse", () => {
    it("parses $$...$$ block math and strips delimiters", () => {
      const doc = "$$E = mc^2$$\n\nOther text";
      const state = EditorState.create({
        doc,
        selection: { anchor: doc.length - 1 }, // cursor outside block
        extensions: [renderModeFacet.of("live")],
      });

      const model = mathBlockSpec.parse!(mockNode("BlockMath", 0, 12), makeWidgetEnv(state));
      expect(model).not.toBeNull();
      expect(model?.latex).toBe("E = mc^2");
      expect(model?.from).toBe(0);
      expect(model?.to).toBe(12);
      expect(model?.inCursor).toBe(false);
    });

    it("returns null for empty $$ delimiters", () => {
      const doc = "$$$$";
      const state = EditorState.create({
        doc,
        extensions: [renderModeFacet.of("live")],
      });

      const model = mathBlockSpec.parse!(
                mockNode("BlockMath", 0, doc.length),
        makeWidgetEnv(state),
      );
      expect(model).toBeNull();
    });

    it("sets inCursor to true when cursor is within block in live mode", () => {
      const doc = "$$\\int_0^1 x dx$$";
      const state = EditorState.create({
        doc,
        selection: { anchor: 5 },
        extensions: [renderModeFacet.of("live")],
      });

      const model = mathBlockSpec.parse!(
                mockNode("BlockMath", 0, doc.length),
        makeWidgetEnv(state),
      );
      expect(model?.inCursor).toBe(true);
    });
  });

  describe("span & render", () => {
    it("returns full span when not inCursor and null when inCursor", () => {
      const state = EditorState.create({ doc: "" });
      const modelOut = { latex: "a + b", from: 0, to: 10, inCursor: false };
      const modelIn = { ...modelOut, inCursor: true };

      expect(mathBlockSpec.span!(modelOut, state)).toEqual({ from: 0, to: 10 });
      expect(mathBlockSpec.span!(modelIn, state)).toBeNull();
    });

    it("returns MathBlockWidget when not inCursor and null when inCursor", () => {
      const state = EditorState.create({
        doc: "$$a + b$$",
        extensions: [renderModeFacet.of("live")],
      });
      const modelOut = { latex: "a + b", from: 0, to: 9, inCursor: false };
      const modelIn = { ...modelOut, inCursor: true };

      const widget = mathBlockSpec.render!(modelOut, state);
      expect(widget).not.toBeNull();
      expect(widget?.constructor.name).toBe("MathBlockWidget");

      expect(mathBlockSpec.render!(modelIn, state)).toBeNull();
    });
  });
});

describe("MathBlockWidget DOM", () => {
  beforeEach(() => {
    clearMathCache();
  });

  it("escapes KaTeX errors before rendering them", async () => {
    vi.mocked(katex.renderToString).mockImplementationOnce(() => {
      throw new Error("<img src=x onerror=alert(1)>");
    });

    const state = EditorState.create({
      doc: "$x = 1$",
      extensions: [renderModeFacet.of("live")],
    });
    const model = { latex: "x = 1", from: 0, to: 9, inCursor: false };
    const widget = mathBlockSpec.render!(model, state)!;
    const mockView = new EditorView({ state });
    const container = widget.toDOM(mockView);
    document.body.appendChild(container);
    await vi.waitFor(() => {
      expect(container.querySelector(".cm-math-error")).not.toBeNull();
    });
    expect(container.querySelector(".cm-math-error")?.textContent).toContain(
      "<img src=x onerror=alert(1)>",
    );
    expect(container.querySelector("img")).toBeNull();
    container.remove();
  });

  it("renders container and updates with KaTeX HTML", async () => {
    const state = EditorState.create({
      doc: "$$x = 1$$",
      extensions: [renderModeFacet.of("live")],
    });
    const model = { latex: "x = 1", from: 0, to: 9, inCursor: false };
    const widget = mathBlockSpec.render!(model, state)!;

    const mockView = new EditorView({ state });
    const container = widget.toDOM(mockView);
    document.body.appendChild(container);
    await vi.waitFor(() => {
      expect(container.querySelector(".katex-display")).not.toBeNull();
    });
    container.remove();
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
    expect((collector.replaces[0].widget as any).constructor.name).toBe(
      "MathInlineWidget",
    );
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
  });
});

describe("integration in live preview", () => {
  it("creates MathBlockWidget decoration for $$...$$ in live preview", () => {
    const doc = "$$E = mc^2$$\n\nSome text";
    const fixture = testMarkdownFixture(doc, {
      renderMode: "live",
      extensions: [registerBlockWidget(mathBlockSpec)],
      selection: doc.length - 1, // cursor on 'Some text'
    });

    const preview = buildPreviewState(fixture.state, false);
    let foundMathBlockWidget = false;
    preview.decorations.between(0, doc.length, (_from, _to, deco) => {
      if (deco.spec.widget?.constructor.name === "MathBlockWidget") {
        foundMathBlockWidget = true;
      }
    });
    expect(foundMathBlockWidget).toBe(true);
  });
});

describe("renderMath and finishRenderMath (MathJax debounced batching)", () => {
  beforeEach(() => {
    clearMathCache();
    vi.clearAllMocks();
    delete (window as any).MathJax;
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
    (window as any).MathJax = {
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

      // Call 1
      const p1 = finishRenderMath();
      p1.then(() => {
        resolved = true;
      });

      // Advance by 50ms — should NOT resolve yet
      vi.advanceTimersByTime(50);
      expect(resolved).toBe(false);

      // Call 2 within the 100ms window — resets the debounce timer and shares the same promise
      const p2 = finishRenderMath();
      expect(p1).toBe(p2);

      // Advance another 60ms (110ms total, but only 60ms since Call 2) — still not resolved
      vi.advanceTimersByTime(60);
      expect(resolved).toBe(false);

      // Advance another 40ms (100ms since Call 2) — now it flushes!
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

      (window as any).MathJax = {
        tex2chtml: vi.fn(),
        chtmlStylesheet,
      };

      const promise = finishRenderMath();
      vi.advanceTimersByTime(100);
      await promise;

      expect(chtmlStylesheet).toHaveBeenCalledTimes(1);
      expect(document.head.contains(mockStyle)).toBe(true);
      expect(mockStyle.dataset.change).toBe("1");

      // Subsequent flush toggles change dataset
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
    delete (window as any).MathJax;
    await loadMathJax();
    expect((window as any).MathJax).toBeDefined();
    expect((window as any).MathJax.startup.typeset).toBe(false);
    expect((window as any).MathJax.options.menuOptions.settings.renderer).toBe("CHTML");
  });
});
