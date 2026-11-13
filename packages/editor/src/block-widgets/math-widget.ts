import { type EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import type { DecorationCollector, DecorationContext } from "../preview/types";
import { revealButton } from "./widget-dom";
import {
  finishRenderMath,
  getMathHtml,
  renderMathHtml,
} from "../math/engine";

// ---------------------------------------------------------------------------
// Block math widget ($$...$$)
// ---------------------------------------------------------------------------

/** LaTeX between the `$$` delimiters, trimmed. */
function blockLatex(raw: string): string {
  return raw
    .replace(/^\$\$\s*/, "")
    .replace(/\s*\$\$$/, "")
    .trim();
}

export const mathBlockSpec: BlockWidgetSpec<string> = {
  id: "math-block",
  claim: (probe) => probe.node === "BlockMath",
  span: (source) => ({ from: source.from, to: source.to }),
  fetch: (source) => {
    const latex = blockLatex(source.text);
    return {
      key: `math-block:${latex}`,
      // Empty `$$ $$` resolves to "" and `paint` shows the raw source.
      load: () => (latex ? renderMathHtml(latex, true) : Promise.resolve("")),
    };
  },
  height: () => 64,
  events: "editor",
  mount: (source, ui) => {
    const container = document.createElement("div");
    container.className = "cm-math-block";
    // Live-only, like the diagram reveal chip: reading mode has no raw source
    // to go back to.
    if (source.mode === "live") container.appendChild(revealButton(ui));

    // The chip is a sibling: `paint` replaces this child wholesale, and a
    // `textContent` write on the block itself would drop the chip's listener.
    const content = document.createElement("div");
    content.className = "cm-math-content";
    content.innerHTML = '<span class="cm-math-loading">…</span>';
    container.appendChild(content);

    const paint = (state: typeof ui.state) => {
      if (state.status !== "ready") return;
      if (state.value) {
        if (content.innerHTML !== state.value) {
          content.innerHTML = state.value;
        }
        void finishRenderMath();
      } else {
        content.textContent = source.text;
      }
      ui.measure();
    };
    paint(ui.state);

    return {
      el: container,
      update(_source, next) {
        paint(next.state);
      },
    };
  },
};

// ---------------------------------------------------------------------------
// Inline math widget ($...$)
// ---------------------------------------------------------------------------

export class MathInlineWidget extends WidgetType {
  constructor(private readonly latex: string) {
    super();
  }

  eq(other: MathInlineWidget): boolean {
    return this.latex === other.latex;
  }

  get estimatedHeight(): number {
    return 24;
  }

  updateDOM(dom: HTMLElement): boolean {
    const cached = getMathHtml(this.latex, false);
    if (cached === undefined) return false;
    if (dom.innerHTML !== cached) {
      dom.innerHTML = cached;
    }
    return true;
  }

  toDOM(_view?: EditorView): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-math-inline";

    // Synchronous fast path.
    const cached = getMathHtml(this.latex, false);
    if (cached !== undefined) {
      span.innerHTML = cached;
      void finishRenderMath();
      return span;
    }

    span.innerHTML = '<span class="cm-math-loading">…</span>';
    void renderMathHtml(this.latex, false).then((html) => {
      // The widget may have been detached before the lazy KaTeX import
      // resolved; painting a detached node is wasted work.
      if (!span.isConnected) return;
      span.innerHTML = html;
      void finishRenderMath();
    });
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/**
 * Inline math handler for the collector tree walk.
 * Called from collector.ts's single tree walk alongside handleInlineNode().
 * Detects InlineMath nodes produced by our mathMarkdownExtension grammar.
 *
 * When the cursor is NOT on the same line as the expression, replaces the
 * full $...$ range (including delimiters) with a rendered MathInlineWidget.
 * When the cursor IS on the line, returns false — raw source stays visible.
 *
 * The isInCodeBlock guard in the tree walk runs before this function is called,
 * so we will never fire inside a FencedCode block.
 */
export function handleInlineMathNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (node.type.name !== "InlineMath") return false;

  // Extract latex content: InlineMath node includes the $ delimiters.
  // Slice the full range and strip the outer $ characters.
  const raw = ctx.state.doc.sliceString(node.from, node.to);
  // raw is "$latex$" — strip leading and trailing $
  if (raw.length < 3) return false; // minimum: "$x$"
  const latex = raw.slice(1, -1).trim();
  if (!latex) return false;

  // Cursor-aware reveal:
  // - In live mode: if the cursor is on the same line, show raw source.
  // - In reading mode: ctx.activeLine is null → always render.
  if (ctx.activeLine !== null) {
    const nodeLine = ctx.state.doc.lineAt(node.from).number;
    if (ctx.activeLine.number === nodeLine) return false;
  }

  // Emit a non-block replace decoration (block:false is default).
  // This swaps the $...$ character range for the rendered MathInlineWidget.
  collector.addReplace(node.from, node.to, new MathInlineWidget(latex));
  return true;
}
