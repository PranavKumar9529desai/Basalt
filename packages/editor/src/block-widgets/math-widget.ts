import { type EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import type { DecorationCollector, DecorationContext } from "../preview/types";
import { INLINE_MATH_REVEAL, revealContextFor } from "../preview/mark-hiding";
import { isRevealed } from "../preview/reveal-policy";
import {
  setWidgetSpan,
  syncWidgetSelection,
} from "../input/widget-selection-overlay";
import { revealButton } from "./widget-dom";
import {
  finishRenderMath,
  getMathHtml,
  renderMathHtml,
} from "../math/engine";

// Block math widget ($$...$$)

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
    const latex = blockLatex(source.content);
    return {
      key: `math-block:${latex}`,
      // Empty `$$ $$` resolves to "" and `paint` shows the raw source.
      load: () => (latex ? renderMathHtml(latex, true) : Promise.resolve("")),
    };
  },
  height: () => 64,
  previewWhileEditing: (source) => blockLatex(source.content).length > 0,
  /** The LaTeX between the delimiters: a click on the preview selects the
   *  equation body so typing rewrites it while `$$` survive. */
  contentSpan: (source) => {
    // A multi-line block inside a container carries `> `/indent markers on its
    // continuation lines. A contiguous selection would include them, so typing
    // over it would rewrite the container syntax; no click-select there.
    if (source.text !== source.content) return null;
    const text = source.text;
    if (!text.startsWith("$$") || !text.endsWith("$$")) return null;
    let from = source.from + 2;
    let to = source.to - 2;
    // `$$\n…\n$$`: the line break adjacent to each delimiter is not content.
    // The doc may keep a `\r\n` separator on Windows-style files.
    if (text.startsWith("$$\r\n")) from += 2;
    else if (text[2] === "\n") from += 1;
    if (text.endsWith("\r\n$$")) to -= 2;
    else if (text[text.length - 3] === "\n") to -= 1;
    return from < to ? { from, to } : null;
  },
  events: "editor",
  mount: (source, ui) => {
    const container = document.createElement("div");
    container.className = "cm-math-block";
    if (source.revealed) {
      // Beside-source copy: the source is right above, so a reveal chip and a
      // second screen-reader copy of the same content are both redundant.
      container.setAttribute("aria-hidden", "true");
    } else if (source.mode === "live") {
      // Live-only, like the diagram reveal chip: reading mode has no raw
      // source to go back to.
      container.appendChild(revealButton(ui));
    }

    // The chip is a sibling: `paint` replaces this child wholesale, and a
    // `textContent` write on the block itself would drop the chip's listener.
    const content = document.createElement("div");
    content.className = "cm-math-content";
    content.innerHTML = '<span class="cm-math-loading">…</span>';
    container.appendChild(content);

    const paint = (next: typeof source, state: typeof ui.state) => {
      if (state.status !== "ready") return;
      const changed = content.innerHTML !== state.value;
      if (state.value) {
        if (changed) content.innerHTML = state.value;
        void finishRenderMath();
      } else {
        content.textContent = next.content;
      }
      // Same output, same height: only a repaint can move the height map.
      // `measure()` is the batched read (requestMeasure), safe from an update
      // or microtask phase.
      if (changed) ui.measure();
    };
    paint(source, ui.state);

    return {
      el: container,
      update(next, nextUi) {
        paint(next, nextUi.state);
      },
    };
  },
};

// Inline math widget ($...$)

export class MathInlineWidget extends WidgetType {
  constructor(
    private readonly latex: string,
    private readonly from?: number,
    private readonly to?: number,
  ) {
    super();
  }

  private get spanLength(): number | undefined {
    return this.from !== undefined && this.to !== undefined
      ? this.to - this.from
      : undefined;
  }

  eq(other: MathInlineWidget): boolean {
    return this.latex === other.latex && this.spanLength === other.spanLength;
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
    setWidgetSpan(dom, this.from, this.to);
    return true;
  }

  toDOM(view?: EditorView): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-math-inline";
    setWidgetSpan(span, this.from, this.to);
    if (view) syncWidgetSelection(span, view.state, this.from, this.to);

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
 * Replaces the full $...$ range (including delimiters) with a rendered
 * MathInlineWidget unless the reveal policy shows the source. The `$`
 * delimiter marks in mark-hiding.ts use the same `INLINE_MATH_REVEAL` rule, so
 * the widget and its delimiters stay in agreement: no bare raw math text
 * without `$`. A non-empty selection keeps the widget (ADR-0142); reading mode
 * renders unconditionally.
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

  // Reveal the raw source (delimiters included) only when the shared policy
  // says the math span is touched; anywhere else the widget stays rendered.
  if (
    isRevealed(
      revealContextFor(ctx),
      { from: node.from, to: node.to },
      INLINE_MATH_REVEAL,
    )
  ) {
    return false;
  }

  // Emit a non-block replace decoration (block:false is default).
  // This swaps the $...$ character range for the rendered MathInlineWidget.
  collector.addReplace(
    node.from,
    node.to,
    new MathInlineWidget(latex, node.from, node.to),
  );
  return true;
}
