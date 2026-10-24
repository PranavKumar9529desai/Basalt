import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import { EditorView, WidgetType } from "@codemirror/view";
import { isDrawingPath } from "@workspace/ui";
import { renderModeFacet } from "../preview/render-mode";
import { drawingSvgFacet } from "../facets";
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
      const svg = await getDrawingSvg(this.path);
      if (!view.dom.isConnected) return;
      if (!svg) return;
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
      wrapper.appendChild(holder);
      notifyEditorOfSizeChange(wrapper, view);
    } catch {
      // Placeholder stays — the embed never breaks the note.
    }
  }

  ignoreEvent(): boolean {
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
  ".cm-embed-drawing-svg svg": {
    width: "100%",
    height: "auto",
    display: "block",
  },
  ".cm-embed-drawing-loading": {
    padding: "16px",
    fontSize: "12px",
    opacity: "0.6",
  },
});
