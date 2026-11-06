import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import { EditorView, WidgetType } from "@codemirror/view";
import { isDrawingPath } from "@workspace/ui";
import { renderModeFacet } from "../preview/render-mode";
import { drawingSvgFacet, openLinkFacet } from "../facets";
import { createCodeToggleButton } from "./code-toggle-button";
import { notifyEditorOfSizeChange } from "./utils";
import { createBoundedCache } from "./cache";
import { setEmbedRawMode } from "../input/embed-state";
import type { BlockWidgetEnv, BlockWidgetSpec } from "./registry";

/** Module-level SVG cache. Key = drawing target path. */
const drawingSvgCache = createBoundedCache<string>(128);

class DrawingWidget extends WidgetType {
  private readonly cacheVersion = drawingSvgCache.version;

  constructor(
    private readonly target: string,
    private readonly path: string,
    public from: number,
    public to: number,
    private readonly isLive: boolean,
  ) {
    super();
  }

  eq(other: DrawingWidget): boolean {
    if (this.cacheVersion !== drawingSvgCache.version) return false;
    if (this.target !== other.target || this.isLive !== other.isLive) {
      return false;
    }
    this.from = other.from;
    this.to = other.to;
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "cm-embed-drawing";

    if (this.isLive) {
      const editBtn = document.createElement("button");
      editBtn.className = "cm-drawing-edit-btn";
      editBtn.title = "Open drawing in editor (Ctrl+click to open in split)";
      editBtn.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';
      editBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const openLink = view.state.facet(openLinkFacet);
        openLink?.(this.path, { split: e.ctrlKey || e.metaKey });
      });
      wrapper.appendChild(editBtn);

      const codeBtn = createCodeToggleButton(view, (v) => {
        v.dispatch({
          effects: setEmbedRawMode.of({ from: this.from, to: this.to }),
          selection: { anchor: this.from },
        });
      });
      wrapper.appendChild(codeBtn);
    }
    const themeMode =
      typeof document !== "undefined"
        ? (document.documentElement.dataset.themeMode ?? "dark")
        : "dark";
    const cacheKey = `${themeMode}:${this.path}`;
    const cached = drawingSvgCache.get(cacheKey);
    if (cached) {
      const holder = document.createElement("div");
      holder.className = "cm-embed-drawing-svg";
      holder.innerHTML = cached;
      this.attachNavigation(holder, view);
      wrapper.appendChild(holder);
      return wrapper;
    }

    const placeholder = document.createElement("div");
    placeholder.className = "cm-embed-drawing-loading";
    placeholder.textContent = "Loading drawing…";
    wrapper.appendChild(placeholder);
    void this.renderAsync(wrapper, placeholder, view);
    return wrapper;
  }

  private async renderAsync(
    wrapper: HTMLElement,
    placeholder: HTMLElement,
    view: EditorView,
  ): Promise<void> {
    try {
      const getDrawingSvg = view.state.facet(drawingSvgFacet);
      if (!getDrawingSvg) return;
      // `this.path` is raw wikilink text; the facet resolves it against the
      // vault link table before reading. Null = the target names no drawing.
      const svg = await getDrawingSvg(this.path);
      if (!view.dom.isConnected) return;
      if (!svg) {
        placeholder.classList.remove("cm-embed-drawing-loading");
        placeholder.classList.add("cm-embed-drawing-missing");
        placeholder.textContent = `Drawing not found: ${this.target}`;
        return;
      }
      const themeMode =
        typeof document !== "undefined"
          ? (document.documentElement.dataset.themeMode ?? "dark")
          : "dark";
      const cacheKey = `${themeMode}:${this.path}`;
      drawingSvgCache.set(cacheKey, svg);
      placeholder.remove();
      const holder = document.createElement("div");
      holder.className = "cm-embed-drawing-svg";
      holder.innerHTML = svg;
      this.attachNavigation(holder, view);
      wrapper.appendChild(holder);
      notifyEditorOfSizeChange(wrapper, view);
    } catch {
      // Placeholder stays — the embed never breaks the note.
    }
  }

  private attachNavigation(holder: HTMLElement, view: EditorView): void {
    holder.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const openLink = view.state.facet(openLinkFacet);
        openLink?.(this.path, { split: true });
      }
    });
    holder.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const openLink = view.state.facet(openLinkFacet);
      openLink?.(this.path, { split: false });
    });
  }

  ignoreEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        ".cm-drawing-edit-btn, .cm-code-btn-toggle, .cm-embed-drawing-svg",
      )
    ) {
      return true;
    }
    return true;
  }
}

interface DrawingModel {
  target: string;
  path: string;
  from: number;
  to: number;
}

const matches = (node: SyntaxNodeRef): boolean => node.type.name === "WikiLink";

const parse = (
  node: SyntaxNodeRef,
  env: BlockWidgetEnv,
): DrawingModel | null => {
  if (node.type.name !== "WikiLink" || node.from < 1) return null;
  if (env.text(node.from - 1, node.from) !== "!") return null;
  const target = env
    .text(node.from + 2, node.to - 2)
    .split("|")[0]
    .split("#")[0]
    .trim();
  const from = node.from - 1;
  const to = node.to;
  if (!target || !isDrawingPath(target)) return null;
  if (env.embedRawMode(from, to)) return null;
  if (!env.hasDrawingSvg) return null;
  return { target, path: target, from, to };
};

const span = (model: DrawingModel): { from: number; to: number } => ({
  from: model.from,
  to: model.to,
});

const render = (
  model: DrawingModel,
  state: EditorState,
): DrawingWidget | null => {
  if (state.facet(renderModeFacet) === "source") return null;
  return new DrawingWidget(
    model.target,
    model.path,
    model.from,
    model.to,
    state.facet(renderModeFacet) === "live",
  );
};

export const drawingBlockSpec: BlockWidgetSpec<DrawingModel> = {
  id: "drawing",
  matches,
  parse,
  span,
  render,
};

/** Theme for drawing embeds. */
export const DRAWING_WIDGET_THEME = EditorView.baseTheme({
  // Invariant: no vertical margin on block widgets — use padding so CM6 HeightMap tracks geometry.
  ".cm-embed-drawing": {
    position: "relative",
    margin: "0",
    padding: "8px 0",
    borderRadius: "8px",
    overflow: "hidden",
  },
  ".cm-embed-drawing-svg": {
    cursor: "pointer",
  },
  ".cm-drawing-edit-btn": {
    position: "absolute",
    top: "6px",
    right: "32px",
    width: "22px",
    height: "22px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--sat-surface-2, rgba(255,255,255,0.06))",
    color: "var(--sat-text-muted, #94a3b8)",
    border: "1px solid var(--sat-layout-border, rgba(255,255,255,0.1))",
    borderRadius: "4px",
    cursor: "pointer",
    opacity: "0",
    transition: "opacity 150ms ease, background 150ms ease",
    zIndex: "5",
  },
  ".cm-embed-drawing:hover .cm-drawing-edit-btn": {
    opacity: "1",
  },
  ".cm-drawing-edit-btn:hover": {
    background: "var(--sat-surface-3, rgba(255,255,255,0.12))",
    color: "var(--sat-text-primary, #fff)",
  },
  ".cm-embed-drawing-svg svg": {
    width: "100%",
    height: "auto",
    display: "block",
  },
  ".cm-embed-drawing-loading": {
    padding: "16px",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
    opacity: "0.6",
  },
  ".cm-embed-drawing-missing": {
    padding: "8px 12px",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
    color: "var(--sat-text-muted, #94a3b8)",
    borderLeft: "2px solid var(--sat-state-warning, #f59e0b)",
  },
});
