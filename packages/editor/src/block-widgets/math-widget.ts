import { type EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetSpec } from "./registry";
import type { DecorationCollector, DecorationContext } from "../preview/types";
import { escapeHtml } from "./utils";
import { createBoundedCache } from "./cache";
import { revealButton } from "./widget-dom";

let mathCompletionPromise: {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason?: unknown) => void;
} | null = null;
let mathDebounceTimer: any = null;
let chtmlStylesheetEl: HTMLElement | null = null;
let katexCssInjected = false;

/**
 * Inject KaTeX's CSS into document.head once.
 * Must be called before or during stylesheet flush.
 * KaTeX renders correctly without its CSS in simple cases, but fonts and
 * spacing are wrong without it.
 */
function ensureKatexCss(): void {
  if (katexCssInjected || typeof document === "undefined") return;
  katexCssInjected = true;
  if (document.querySelector("[data-katex-css]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.setAttribute("data-katex-css", "");
  // Vite resolves this ?url import to the katex dist asset path at build time.
  // At runtime this becomes a chunk-relative URL.
  link.href = new URL("katex/dist/katex.min.css", import.meta.url).href;
  document.head.appendChild(link);
}

/**
 * Batches MathJax stylesheet recalculation and KaTeX CSS injection with a
 * 100ms debounce guard (Obsidian finishRenderMath / dW pattern).
 *
 * Multiple equations on a document trigger ONE stylesheet injection after
 * rendering settles, preventing layout thrashing on math-heavy notes.
 */
export function finishRenderMath(): Promise<void> {
  if (!mathCompletionPromise) {
    mathCompletionPromise = Promise.withResolvers<void>();
  }

  clearTimeout(mathDebounceTimer);

  mathDebounceTimer = setTimeout(() => {
    flushMathStylesheet();
  }, 100);

  return mathCompletionPromise.promise;
}

function flushMathStylesheet(): void {
  mathDebounceTimer = null;
  const current = mathCompletionPromise;

  try {
    if (typeof document !== "undefined") {
      // 1. MathJax CHTML stylesheet batching (matching Obsidian's pW)
      const mathJax =
        typeof window !== "undefined" ? (window as any).MathJax : null;
      if (mathJax && typeof mathJax.chtmlStylesheet === "function") {
        const sheet = mathJax.chtmlStylesheet();
        if (!chtmlStylesheetEl || sheet !== chtmlStylesheetEl) {
          if (
            chtmlStylesheetEl &&
            typeof (chtmlStylesheetEl as any).detach === "function"
          ) {
            (chtmlStylesheetEl as any).detach();
          } else if (chtmlStylesheetEl?.parentNode) {
            chtmlStylesheetEl.remove();
          }
          chtmlStylesheetEl = sheet;
          document.head.appendChild(sheet);
        }
        if (chtmlStylesheetEl?.dataset) {
          chtmlStylesheetEl.dataset.change =
            chtmlStylesheetEl.dataset.change === "1" ? "2" : "1";
        }
      }

      // 2. KaTeX CSS injection
      ensureKatexCss();
    }
  } finally {
    if (current) {
      current.resolve();
      if (mathCompletionPromise === current) {
        mathCompletionPromise = null;
      }
    }
  }
}

/**
 * Render LaTeX math using the MathJax engine if available, or KaTeX fallback.
 * Returns an HTMLElement.
 *
 * Batches stylesheet recalculations via `finishRenderMath()` to avoid
 * layout thrashing on documents with multiple equations.
 */
export function renderMath(source: string, display: boolean): HTMLElement {
  if (typeof window !== "undefined" && (window as any).MathJax?.tex2chtml) {
    const el = (window as any).MathJax.tex2chtml(source, { display });
    void finishRenderMath();
    return el;
  }

  const container = document.createElement(display ? "div" : "span");
  container.className = display
    ? "cm-math-block math-block"
    : "cm-math-inline math-inline";

  const cached = display
    ? mathBlockCache.get(source)
    : mathInlineCache.get(source);
  if (cached) {
    container.innerHTML = cached;
    void finishRenderMath();
    return container;
  }

  container.innerHTML = '<span class="cm-math-loading">…</span>';
  // Exception: dynamic import keeps heavy vendor runtime (katex ~240KB) in a separate chunk per CONVENTIONS.md §2.4 and ADR-032
  import("katex")
    .then(({ default: katex }) => {
      try {
        const html = katex.renderToString(source, {
          displayMode: display,
          throwOnError: false,
          output: "html",
          strict: "ignore",
        });
        if (display) mathBlockCache.set(source, html);
        else mathInlineCache.set(source, html);
        container.innerHTML = html;
      } catch (err) {
        container.innerHTML = `<span class="cm-math-error">${escapeHtml(String(err))}</span>`;
      }
      void finishRenderMath();
    })
    .catch((err) => {
      container.innerHTML = `<span class="cm-math-error">${escapeHtml(String(err))}</span>`;
      void finishRenderMath();
    });

  return container;
}

/**
 * Load MathJax configuration and runtime. Returns a promise that resolves
 * when MathJax is initialized and ready.
 */
export async function loadMathJax(): Promise<void> {
  if (typeof window === "undefined") return;
  if ((window as any).MathJax?.tex2chtml) return;

  (window as any).MathJax = (window as any).MathJax || {
    tex: {
      inlineMath: [],
      displayMath: [],
      processEscapes: false,
      processEnvironments: false,
      processRefs: false,
    },
    startup: {
      typeset: false,
    },
    options: {
      enableMenu: false,
      menuOptions: {
        settings: { renderer: "CHTML" },
      },
      renderActions: { assistiveMml: [] },
      safeOptions: {
        safeProtocols: {
          http: true,
          https: true,
          file: true,
          javascript: false,
          data: false,
        },
      },
    },
  };
}
// ---------------------------------------------------------------------------
// Module-level caches (content-keyed)
// ---------------------------------------------------------------------------

/** Block math HTML cache. Key = latex source string. */
const mathBlockCache = /*#__PURE__*/ createBoundedCache<string>(256, { contentKeyed: true });

/** Inline math HTML cache. Key = latex source string. */
const mathInlineCache = /*#__PURE__*/ createBoundedCache<string>(256, { contentKeyed: true });

/** Exported so apps/desktop can clear on vault reload or theme change. */
export function clearMathCache(): void {
  mathBlockCache.clear();
  mathInlineCache.clear();
  clearTimeout(mathDebounceTimer);
  mathDebounceTimer = null;
  if (mathCompletionPromise) {
    mathCompletionPromise.resolve();
    mathCompletionPromise = null;
  }
  if (chtmlStylesheetEl?.parentNode) {
    chtmlStylesheetEl.remove();
  }
  chtmlStylesheetEl = null;
}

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

/** Render to KaTeX HTML. Never rejects: failures become the error span the
 *  old widget painted. */
async function renderBlockMathHtml(latex: string): Promise<string> {
  const cached = mathBlockCache.get(latex);
  if (cached) return cached;
  // Exception: dynamic import keeps heavy vendor runtime (katex ~240KB) in a
  // separate chunk per CONVENTIONS.md §2.4 and ADR-032.
  try {
    const { default: katex } = await import("katex");
    const html = katex.renderToString(latex, {
      displayMode: true, // block / display math
      throwOnError: false, // render partial output; mark errors inline
      output: "html", // HTML+CSS, not MathML — consistent cross-browser
      // Strict: false allows unknown macros to render as their name
      // rather than throwing. Matches Obsidian's behavior.
      strict: "ignore",
    });
    mathBlockCache.set(latex, html);
    return html;
  } catch (err) {
    return `<span class="cm-math-error">${escapeHtml(String(err))}</span>`;
  }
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
      load: () => (latex ? renderBlockMathHtml(latex) : Promise.resolve("")),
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
    const cached = mathInlineCache.get(this.latex);
    if (cached) {
      if (dom.innerHTML !== cached) {
        dom.innerHTML = cached;
      }
      return true;
    }
    return false;
  }

  toDOM(_view?: EditorView): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-math-inline";

    // Synchronous fast path
    const cached = mathInlineCache.get(this.latex);
    if (cached) {
      span.innerHTML = cached;
      void finishRenderMath();
      return span;
    }

    // After the first `import('katex')` the module is cached in the JS module
    // registry — subsequent calls resolve synchronously without a network fetch.
    const latex = this.latex;
    // Exception: dynamic import keeps heavy vendor runtime (katex ~240KB) in a separate chunk per CONVENTIONS.md §2.4 and ADR-032
    import("katex").then(({ default: katex }) => {
      if (!span.isConnected) return;
      try {
        const html = katex.renderToString(latex, {
          displayMode: false, // inline math
          throwOnError: false,
          output: "html",
          strict: "ignore",
        });
        mathInlineCache.set(latex, html);
        span.innerHTML = html;
      } catch {
        // Fallback: show raw source in error style
        span.innerHTML = `<span class="cm-math-error">$${escapeHtml(latex)}$</span>`;
      }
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
