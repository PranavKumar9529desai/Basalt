import { escapeHtml } from "../lib/escape";
import { createBoundedCache } from "../lib/cache";

/**
 * The one math engine: KaTeX (lazy) with a MathJax fast path when the host
 * already loaded MathJax. Both the CM math widget and the static inline
 * renderer (table cells) go through this module; caches and stylesheet
 * batching are shared.
 */

let mathCompletionPromise: {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason?: unknown) => void;
} | null = null;
let mathDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let chtmlStylesheetEl: HTMLElement | null = null;
let katexCssInjected = false;

/** The host may preload MathJax; these are the members Basalt uses. */
interface MathJaxGlobal {
  tex2chtml?(source: string, options: { display: boolean }): HTMLElement;
  chtmlStylesheet?(): HTMLElement;
}

interface MathJaxWindow {
  MathJax?: MathJaxGlobal;
}

/** MathJax is injected by the host, so the DOM lib type cannot know it. */
function mathJax(): MathJaxGlobal | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as MathJaxWindow).MathJax ?? null;
}

/** MathJax's stylesheet element exposes a detach() the DOM type lacks. */
interface DetachableElement {
  detach?(): void;
}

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

  clearTimeout(mathDebounceTimer ?? undefined);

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
      const mj = mathJax();
      if (mj?.chtmlStylesheet) {
        const sheet = mj.chtmlStylesheet();
        if (!chtmlStylesheetEl || sheet !== chtmlStylesheetEl) {
          const detachable = chtmlStylesheetEl as DetachableElement | null;
          if (detachable?.detach) {
            detachable.detach();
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

// ---------------------------------------------------------------------------
// Module-level caches (content-keyed)
// ---------------------------------------------------------------------------

/** Block math HTML cache. Key = latex source string. */
const mathBlockCache = /*#__PURE__*/ createBoundedCache<string>(256, {
  contentKeyed: true,
});

/** Inline math HTML cache. Key = latex source string. */
const mathInlineCache = /*#__PURE__*/ createBoundedCache<string>(256, {
  contentKeyed: true,
});

/** Cached KaTeX HTML for `source`, or undefined when it has not rendered yet. */
export function getMathHtml(
  source: string,
  display: boolean,
): string | undefined {
  return (display ? mathBlockCache : mathInlineCache).get(source);
}

/**
 * Render LaTeX to KaTeX HTML. Never rejects: failures become the error span
 * the CM widget paints. Cached by source text and display mode.
 */
export async function renderMathHtml(
  source: string,
  display: boolean,
): Promise<string> {
  const cache = display ? mathBlockCache : mathInlineCache;
  const cached = cache.get(source);
  if (cached !== undefined) return cached;
  try {
    // Exception: dynamic import keeps heavy vendor runtime (katex ~240KB) in a
    // separate chunk per CONVENTIONS.md §2.4 and ADR-032.
    const { default: katex } = await import("katex");
    const html = katex.renderToString(source, {
      displayMode: display,
      throwOnError: false, // render partial output; mark errors inline
      output: "html", // HTML+CSS, not MathML — consistent cross-browser
      // Strict: ignore allows unknown macros to render as their name rather
      // than throwing. Matches Obsidian's behavior.
      strict: "ignore",
    });
    cache.set(source, html);
    return html;
  } catch (err) {
    return `<span class="cm-math-error">${escapeHtml(String(err))}</span>`;
  }
}

/**
 * Render LaTeX math using the MathJax engine if available, or KaTeX fallback.
 * Returns an HTMLElement synchronously; the KaTeX path paints a loading
 * placeholder and patches it when the lazy import resolves.
 *
 * Batches stylesheet recalculations via `finishRenderMath()` to avoid
 * layout thrashing on documents with multiple equations.
 */
export function renderMath(source: string, display: boolean): HTMLElement {
  const mj = mathJax();
  if (mj?.tex2chtml) {
    const el = mj.tex2chtml(source, { display });
    void finishRenderMath();
    return el;
  }

  const container = document.createElement(display ? "div" : "span");
  container.className = display
    ? "cm-math-block math-block"
    : "cm-math-inline math-inline";

  const cached = (display ? mathBlockCache : mathInlineCache).get(source);
  if (cached !== undefined) {
    container.innerHTML = cached;
    void finishRenderMath();
    return container;
  }

  container.innerHTML = '<span class="cm-math-loading">…</span>';
  void renderMathHtml(source, display).then((html) => {
    container.innerHTML = html;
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
  if (mathJax()?.tex2chtml) return;

  const host = window as unknown as MathJaxWindow & {
    MathJax?: MathJaxGlobal & Record<string, unknown>;
  };
  host.MathJax = host.MathJax || {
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

/** Exported so apps/desktop can clear on vault reload or theme change. */
export function clearMathCache(): void {
  mathBlockCache.clear();
  mathInlineCache.clear();
  clearTimeout(mathDebounceTimer ?? undefined);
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
