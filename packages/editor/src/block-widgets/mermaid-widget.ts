import type { Mounted } from "pele";
import type { BlockProbe, BlockWidgetSpec } from "./registry";
import { createBoundedCache } from "../lib/cache";
import { revealButton } from "./widget-dom";
import { rebuildStats } from "../perf/rebuild-stats";

// ---------------------------------------------------------------------------
// Mermaid Vault Trust Sandbox (Obsidian mermaid-vault-trust)
// ---------------------------------------------------------------------------

export const MERMAID_VAULT_TRUST_KEY = "mermaid-vault-trust";

/**
 * Broadcast after anything that changes how diagrams must look (vault trust,
 * theme, base font). Every mounted editor listens and rebuilds; the widget
 * identity folds the current values in, so the rebuild remounts the diagrams
 * instead of leaving stale SVG in place. A DOM event avoids a module-level
 * registry of views and works across panes.
 */
export const MERMAID_APPEARANCE_EVENT = "basalt:mermaid-appearance";

function notifyAppearanceChanged(): void {
  if (typeof document === "undefined") return;
  document.dispatchEvent(new Event(MERMAID_APPEARANCE_EVENT));
}

/** Check if Mermaid diagrams are trusted in the current vault.
 *  Untrusted vaults display an .is-guarded banner blocking rendering to
 *  prevent SVG script injection / XSS. */
export function isMermaidVaultTrusted(vaultId?: string): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    const raw = vaultId
      ? (localStorage.getItem(`${vaultId}-${MERMAID_VAULT_TRUST_KEY}`) ??
        localStorage.getItem(MERMAID_VAULT_TRUST_KEY))
      : localStorage.getItem(MERMAID_VAULT_TRUST_KEY);
    if (!raw) return false;
    return raw === "true" || JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

/** Set vault trust for Mermaid rendering. Bumps the diagram identity so every
 *  editor pane remounts its diagrams on the next rebuild. */
export function setMermaidVaultTrust(trusted: boolean, vaultId?: string): void {
  if (typeof localStorage !== "undefined") {
    try {
      const key = vaultId
        ? `${vaultId}-${MERMAID_VAULT_TRUST_KEY}`
        : MERMAID_VAULT_TRUST_KEY;
      if (trusted) {
        localStorage.setItem(key, "true");
      } else {
        localStorage.removeItem(key);
      }
    } catch {
      // LocalStorage quota or access error
    }
  }
  clearMermaidCache();
  notifyAppearanceChanged();
}

// ---------------------------------------------------------------------------
// Theme — read at build time; the theme mode is part of the diagram identity,
// so a theme flip requires a rebuild (the app broadcasts
// MERMAID_APPEARANCE_EVENT, and every pane rebuilds its decorations).
// ---------------------------------------------------------------------------

function currentMermaidTheme(): "dark" | "default" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.themeMode === "light"
    ? "default"
    : "dark";
}

// ---------------------------------------------------------------------------
// Module-level SVG cache (content-keyed)
// ---------------------------------------------------------------------------

/**
 * Pele is loaded on first diagram, not with the module: it is 3.8 MB of
 * script, and a widget module that imports it statically drags the whole
 * runtime into every chunk that touches the editor barrel.
 */
type PeleModule = typeof import("pele");
let pelePromise: Promise<PeleModule> | null = null;
function loadPele(): Promise<PeleModule> {
  pelePromise ??= import("pele");
  return pelePromise;
}

/** Bumped when the caches are cleared, so one diagram identity (`key`) changes
 *  and mounted widgets cannot be reused across it. */
let diagramCacheVersion = 0;

/** Rendered height per `${theme}:${text}`, learned on mount and read by
 *  `height()` on the next visit. A resize or type-size change keeps the old
 *  estimate until the diagram is mounted again and re-measures. */
const diagramHeightCache = /*#__PURE__*/ createBoundedCache<number>(128, {
  contentKeyed: true,
});

/** Fallback box for a diagram that has never been mounted. */
const MERMAID_DEFAULT_HEIGHT = 220;

/** Exported so apps/desktop can clear on theme change or vault reload. */
export function clearMermaidCache(): void {
  diagramCacheVersion += 1;
  diagramHeightCache.clear();
}

function diagramKey(text: string): string {
  return `${diagramCacheVersion}:${currentMermaidTheme()}:${isMermaidVaultTrusted()}:${text}`;
}

// ---------------------------------------------------------------------------
// Stable ID helper
// ---------------------------------------------------------------------------

/** Short, CSS-safe, stable ID derived from diagram source text.
 *  mermaid.render() needs a unique element id per invocation — using a stable
 *  hash avoids accumulating orphaned #d{n} elements in the document. */
function stableId(text: string): string {
  return btoa(encodeURIComponent(text))
    .slice(0, 12)
    .replace(/[^a-zA-Z0-9]/g, "x");
}

/** Concrete font family stacks for Canvas 2D text measurement. */
export interface DiagramFontFamily {
  sans: string;
  mono: string;
}

/** Canonical base font stacks matching tokens/base.json for fallback measurement. */
const CANONICAL_FALLBACK_SANS =
  'ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, Inter, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
const CANONICAL_FALLBACK_MONO =
  "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";

function readConcreteFont(
  style: CSSStyleDeclaration | null,
  varName: string,
  fallback: string,
): string {
  if (!style) return fallback;
  const raw = style.getPropertyValue(varName).trim();
  return raw && !raw.startsWith("var(") ? raw : fallback;
}

/** Resolves concrete CSS font-family strings for Canvas 2D text measurement.
 *  HTML5 Canvas 2D ctx.font rejects CSS var() expressions and resets to 10px sans-serif.
 *  Supplying concrete font stacks ensures Pele measures text at actual pixel size
 *  so node text wraps accurately and never overflows node boundaries. */
export function resolveDiagramFontFamily(): DiagramFontFamily {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { sans: CANONICAL_FALLBACK_SANS, mono: CANONICAL_FALLBACK_MONO };
  }

  try {
    const bodyStyle = getComputedStyle(document.body);
    const sans = readConcreteFont(
      bodyStyle,
      "--sat-font-sans",
      bodyStyle.fontFamily || CANONICAL_FALLBACK_SANS,
    );
    const mono = readConcreteFont(
      bodyStyle,
      "--sat-font-mono",
      CANONICAL_FALLBACK_MONO,
    );
    return { sans, mono };
  } catch {
    return { sans: CANONICAL_FALLBACK_SANS, mono: CANONICAL_FALLBACK_MONO };
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function isMermaidFence(probe: BlockProbe): boolean {
  if (probe.bodyLength === 0) return false;
  return (
    probe.node === "Mermaid" ||
    (probe.node === "FencedCode" && probe.info === "mermaid")
  );
}

export const mermaidBlockSpec: BlockWidgetSpec<void> = {
  id: "mermaid",
  claim: isMermaidFence,
  // No data source: the request exists purely to carry the identity (theme +
  // trust + cache version + source), so a change of any of them remounts.
  fetch: (source) => ({
    key: `mermaid:${diagramKey(source.body)}`,
    load: async () => undefined,
  }),
  mount(source, ui) {
    rebuildStats.toDom += 1;
    const text = source.body;
    const trusted = isMermaidVaultTrusted();

    const container = document.createElement("div");
    let mounted: Mounted | null = null;
    ui.onDispose(() => {
      mounted?.destroy();
      mounted = null;
    });

    const learnHeight = () => {
      if (typeof requestAnimationFrame !== "function") return;
      requestAnimationFrame(() => {
        if (!container.isConnected) return;
        if (container.querySelector(".cm-mermaid-loading")) return;
        const height = container.offsetHeight;
        if (height > 0) diagramHeightCache.set(diagramKey(text), height);
      });
    };

    const showError = () => {
      container.innerHTML = "";
      container.classList.add("cm-mermaid-container", "mermaid-wrapper");
      const errDiv = document.createElement("div");
      errDiv.className = "cm-mermaid-error";
      errDiv.textContent = "Diagram could not be rendered.";
      container.appendChild(errDiv);
      ui.measure();
      learnHeight();
    };

    const mountDiagram = async (wrapper: HTMLElement, placeholder: HTMLElement) => {
      try {
        const mod = await loadPele();
        const pele = (mod as { default?: PeleModule }).default ?? mod;
        if (ui.signal.aborted || !container.isConnected) return;
        if (!pele.supports(text)) throw new Error("unsupported diagram");
        const id = `cm-pele-${stableId(text)}`;
        const { sans, mono } = resolveDiagramFontFamily();
        const availableWidth =
          container.clientWidth ||
          (typeof window !== "undefined" ? window.innerWidth : 700);
        const next = pele.mount(wrapper, text, {
          idPrefix: id,
          fontFamily: sans,
          fontFamilyMono: mono,
          maxWidth: availableWidth,
          zoom: "auto",
        });
        if (ui.signal.aborted) {
          next.destroy();
          return;
        }
        if (next.error) {
          next.destroy();
          throw next.error;
        }
        placeholder.remove();
        mounted = next;
        ui.measure();
        learnHeight();
      } catch {
        if (ui.signal.aborted || !container.isConnected) return;
        placeholder.remove();
        showError();
      }
    };

    if (!trusted) {
      // Untrusted vault: banner blocks rendering (script-injection guard).
      container.classList.add(
        "cm-mermaid-container",
        "mermaid-wrapper",
        "is-guarded",
      );

      const header = document.createElement("div");
      header.className = "mermaid-guard-header";

      const textDiv = document.createElement("div");
      textDiv.className = "mermaid-guard-text";

      const title = document.createElement("div");
      title.className = "mermaid-guard-title";
      title.textContent = "Display Mermaid diagrams in this vault?";

      const desc = document.createElement("div");
      desc.className = "mermaid-guard-description";
      desc.textContent = "Only allow if you trust the contents of this vault.";

      textDiv.appendChild(title);
      textDiv.appendChild(desc);
      header.appendChild(textDiv);

      const actions = document.createElement("div");
      actions.className = "mermaid-guard-actions";

      const trustBtn = document.createElement("button");
      trustBtn.className = "mermaid-guard-btn";
      trustBtn.type = "button";
      trustBtn.textContent = "Trust vault";
      trustBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        setMermaidVaultTrust(true);
      });
      actions.appendChild(trustBtn);
      header.appendChild(actions);
      container.appendChild(header);

      const sourceDiv = document.createElement("div");
      sourceDiv.className = "mermaid-guard-source";
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.className = "language-mermaid";
      code.textContent = text;
      pre.appendChild(code);
      sourceDiv.appendChild(pre);
      container.appendChild(sourceDiv);
      return { el: container };
    }

    container.classList.add("cm-mermaid-container", "mermaid-wrapper");

    if (source.mode === "live") {
      container.appendChild(revealButton(ui));
    }

    const svgWrapper = document.createElement("div");
    svgWrapper.className = "cm-mermaid-svg";
    container.appendChild(svgWrapper);

    const placeholder = document.createElement("div");
    placeholder.className = "cm-mermaid-loading";
    placeholder.textContent = "Rendering diagram…";
    container.appendChild(placeholder);

    void mountDiagram(svgWrapper, placeholder);

    return { el: container };
  },
  // CM sizes an off-screen block before any DOM exists; use the height the
  // last mount learned for this exact diagram + appearance.
  height: (source) =>
    diagramHeightCache.get(diagramKey(source.body)) ?? MERMAID_DEFAULT_HEIGHT,
  events: "own",
};
