import { Facet, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { Mounted } from "pele";
import type { BlockWidgetEnv, BlockWidgetSpec } from "./registry";
import { renderModeFacet, type RenderMode } from "../preview/render-mode";
import { createCodeToggleButton } from "./code-toggle-button";
import { notifyEditorOfSizeChange } from "./utils";
import { createBoundedCache } from "./cache";
import { rebuildStats } from "../perf/rebuild-stats";

// ---------------------------------------------------------------------------
// Mermaid Vault Trust Sandbox & Facet (Obsidian mermaid-vault-trust)
// ---------------------------------------------------------------------------

export const MERMAID_VAULT_TRUST_KEY = "mermaid-vault-trust";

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

/** Set vault trust for Mermaid rendering and refresh all mounted diagrams. */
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
  refreshMermaidWidgets();
}

export const mermaidTrustFacet = /*#__PURE__*/ Facet.define<boolean, boolean>({
  combine: (values) =>
    values.length > 0 ? values[0] : isMermaidVaultTrusted(),
});

export const defaultMermaidTrust: Extension = mermaidTrustFacet.compute(
  [],
  () => isMermaidVaultTrusted(),
);

/** Live Mermaid widgets mounted in editor surfaces. */
const liveMermaidWidgets = new Set<MermaidWidget>();

/** Refresh every mounted Mermaid diagram in place (e.g. after trust changes). */
export function refreshMermaidWidgets(): void {
  for (const widget of Array.from(liveMermaidWidgets)) {
    widget.refresh();
  }
}

// ---------------------------------------------------------------------------
// Mermaid theme facet — injected so the widget can re-initialize on theme
// change without a hard-coded theme. Defaults to "dark".
// ---------------------------------------------------------------------------

function currentMermaidTheme(): "dark" | "default" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.themeMode === "light"
    ? "default"
    : "dark";
}

const mermaidThemeFacet = /*#__PURE__*/ Facet.define<string, string>({
  combine: (values) => (values.length > 0 ? values[0] : currentMermaidTheme()),
});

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

/** Bumped when the diagram caches are cleared, so widgets mounted before a
 *  theme or vault change are never reused by CM6's `eq()`. */
let diagramCacheVersion = 0;

/** Rendered height per `${theme}:${text}`, learned on mount and read by
 *  `estimatedHeight` on the next visit. A resize or type-size change keeps the
 *  old estimate until the diagram is mounted again and re-measures. */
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
// Widget
// ---------------------------------------------------------------------------

class MermaidWidget extends WidgetType {
  private readonly cacheVersion = diagramCacheVersion;
  private dom: HTMLElement | null = null;
  private view: EditorView | null = null;
  private cacheKey: string;
  private mounted: Mounted | null = null;

  constructor(
    private readonly diagramText: string,
    public from: number,
    private readonly renderMode: RenderMode,
    private theme: string,
    public isTrusted: boolean,
  ) {
    super();
    this.cacheKey = `${this.theme}:${this.diagramText}`;
  }

  /** CM6 calls eq() before toDOM() — if true, existing DOM node is reused and
   *  shifted `from` is adopted so the code-toggle button stays accurate. */
  eq(other: MermaidWidget): boolean {
    if (this.cacheVersion !== diagramCacheVersion) return false;
    if (
      this.diagramText !== other.diagramText ||
      this.theme !== other.theme ||
      this.renderMode !== other.renderMode ||
      this.isTrusted !== other.isTrusted
    ) {
      return false;
    }
    this.from = other.from;
    return true;
  }

  destroy(): void {
    if (this.mounted) {
      this.mounted.destroy();
      this.mounted = null;
    }
    liveMermaidWidgets.delete(this);
    this.dom = null;
    this.view = null;
  }

  refresh(): void {
    if (this.mounted) {
      this.mounted.destroy();
      this.mounted = null;
    }
    if (!this.dom || !this.dom.isConnected || !this.view) return;
    const currentTrust = isMermaidVaultTrusted();
    const currentTheme = currentMermaidTheme();
    if (this.isTrusted !== currentTrust || this.theme !== currentTheme) {
      this.isTrusted = currentTrust;
      this.theme = currentTheme;
      this.cacheKey = `${this.theme}:${this.diagramText}`;
      this.renderInto(this.dom, this.view);
      notifyEditorOfSizeChange(this.dom, this.view);
    }
  }
  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement("div");
    this.dom = container;
    this.view = view;
    liveMermaidWidgets.add(this);
    rebuildStats.toDom += 1;

    this.renderInto(container, view);
    return container;
  }

  /** CM sizes an off-screen block by `estimatedHeight` before any DOM exists;
   *  a diagram's height is unknown until Pele mounts, so use what the last
   *  mount measured. */
  get estimatedHeight(): number {
    return diagramHeightCache.get(this.cacheKey) ?? MERMAID_DEFAULT_HEIGHT;
  }

  /** Remember the rendered height for the next visit. Deferred one frame and
   *  only called once a real diagram is in the DOM — `toDOM` runs before CM
   *  attaches the node (offsetHeight is 0 there), and a synchronous read would
   *  force layout inside CM's own update. */
  private learnHeight(container: HTMLElement): void {
    if (typeof requestAnimationFrame !== "function") return;
    requestAnimationFrame(() => {
      if (!container.isConnected) return;
      if (container.querySelector(".cm-mermaid-loading")) return;
      const height = container.offsetHeight;
      if (height > 0) diagramHeightCache.set(this.cacheKey, height);
    });
  }

  private renderInto(container: HTMLElement, view: EditorView): void {
    container.innerHTML = "";

    // --- Untrusted vault: render .is-guarded banner blocking execution ---
    if (!this.isTrusted) {
      container.className = "cm-mermaid-container mermaid-wrapper is-guarded";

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
      trustBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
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
      code.textContent = this.diagramText;
      pre.appendChild(code);
      sourceDiv.appendChild(pre);
      container.appendChild(sourceDiv);

      return;
    }

    // --- Trusted vault: normal diagram rendering path ---
    container.className = "cm-mermaid-container mermaid-wrapper";

    // Code-toggle button (same UX as DQL): click to navigate caret into the
    // raw source block so the user can edit it. Only in live preview mode.
    if (this.renderMode === "live") {
      const codeBtn = createCodeToggleButton(view, (v) => {
        v.dispatch({ selection: { anchor: this.from } });
      });
      container.appendChild(codeBtn);
    }

    const svgWrapper = document.createElement("div");
    svgWrapper.className = "cm-mermaid-svg";
    container.appendChild(svgWrapper);

    const placeholder = document.createElement("div");
    placeholder.className = "cm-mermaid-loading";
    placeholder.textContent = "Rendering diagram…";
    container.appendChild(placeholder);

    void this.mountDiagram(svgWrapper, placeholder, container, view);
  }

  /** Loads Pele on demand, then mounts. Anything it cannot render — an
   *  unsupported type, or a mount error — becomes an explicit error box. */
  private async mountDiagram(
    svgWrapper: HTMLElement,
    placeholder: HTMLElement,
    container: HTMLElement,
    view: EditorView,
  ): Promise<void> {
    try {
      // Dynamic import interop: a CJS bundle surfaces its API on `default`.
      const mod = await loadPele();
      const pele = (mod as { default?: PeleModule }).default ?? mod;
      if (!container.isConnected) return;
      if (!pele.supports(this.diagramText)) {
        throw new Error("unsupported diagram");
      }
      const id = `cm-pele-${stableId(this.diagramText)}`;
      const { sans, mono } = resolveDiagramFontFamily();
      const availableWidth =
        view.scrollDOM?.clientWidth ||
        view.dom?.clientWidth ||
        (typeof window !== "undefined" ? window.innerWidth : 700);
      const mounted = pele.mount(svgWrapper, this.diagramText, {
        idPrefix: id,
        fontFamily: sans,
        fontFamilyMono: mono,
        maxWidth: availableWidth,
        zoom: "auto",
      });
      if (mounted.error) {
        mounted.destroy();
        throw mounted.error;
      }
      placeholder.remove();
      this.mounted = mounted;
      notifyEditorOfSizeChange(container, view);
      this.learnHeight(container);
    } catch {
      if (!container.isConnected) return;
      placeholder.remove();
      svgWrapper.remove();
      const errDiv = document.createElement("div");
      errDiv.className = "cm-mermaid-error";
      errDiv.textContent = "Diagram could not be rendered.";
      container.appendChild(errDiv);
      notifyEditorOfSizeChange(container, view);
      this.learnHeight(container);
    }
  }

  /**
   * Ignore all editor events inside the widget: a click must not move the
   * caret into the ```mermaid block (that collapses the decoration to raw source
   * via `inCursor`), so zoom (+/-), pan, and links stay interactive.
   * Only the code toggle button dispatches a selection to reveal raw markdown.
   */
  ignoreEvent(_event?: Event): boolean {
    return true;
  }
}

// ---------------------------------------------------------------------------
// BlockWidgetSpec model
// ---------------------------------------------------------------------------

interface MermaidModel {
  /** Diagram source text — everything between the fences, trimmed. */
  diagramText: string;
  /** Character position of the opening fence line start. */
  from: number;
  /** Character position of the closing fence line end. */
  to: number;
  /** True when the caret is inside the block in live mode. No replace emitted. */
  inCursor: boolean;
  /** Mermaid theme string, resolved at render time when omitted. */
  theme?: string;
  /** True when the vault is trusted for Mermaid diagram evaluation. */
  isTrusted?: boolean;
}

const matches = (node: SyntaxNodeRef): boolean => node.type.name === "Mermaid";

const parse = (
  node: SyntaxNodeRef,
  env: BlockWidgetEnv,
): MermaidModel | null => {
  if (node.type.name !== "Mermaid") return null;

  const startLine = env.lineAt(node.from);
  const endLine = env.lineAt(node.to);
  const bodyStart = startLine.to + 1;
  const bodyEnd = endLine.from;
  const diagramText =
    bodyStart < bodyEnd ? env.text(bodyStart, bodyEnd).trim() : "";
  if (!diagramText) return null;

  // In reading mode the caret must not collapse the block to raw source
  // (same contract as the DQL widget).
  const inCursor =
    env.renderMode === "live" &&
    env.headPos >= node.from &&
    env.headPos <= node.to;

  return { diagramText, from: node.from, to: endLine.to, inCursor };
};

const span = (model: MermaidModel): { from: number; to: number } | null => {
  // When cursor is inside the block, emit NO replacement so raw source is
  // directly editable/navigable (same pattern as html-block.ts).
  if (model.inCursor) return null;
  return { from: model.from, to: model.to };
};

const renderWidget = (
  model: MermaidModel,
  state: EditorState,
): MermaidWidget | null => {
  if (model.inCursor) return null;
  const isTrusted = model.isTrusted ?? state.facet(mermaidTrustFacet);
  const theme = model.theme ?? state.facet(mermaidThemeFacet);
  return new MermaidWidget(
    model.diagramText,
    model.from,
    state.facet(renderModeFacet),
    theme,
    isTrusted,
  );
};

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

export const mermaidBlockSpec: BlockWidgetSpec<MermaidModel> = {
  id: "mermaid",
  matches,
  parse,
  span,
  render: renderWidget,
};

export const defaultMermaidTheme: Extension = mermaidThemeFacet.compute(
  [],
  () => currentMermaidTheme(),
);
