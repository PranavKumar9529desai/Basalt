import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
  type PluginValue,
} from "@codemirror/view";
import { resolveAssetFacet } from "../facets";
import {
  classifyMediaExtension,
  extensionOf,
  scanEmbedWikiLinks,
} from "./embed-utils";
import { createCodeToggleButton } from "../block-widgets/code-toggle-button";
import { isEmbedInRawMode, setEmbedRawMode } from "./embed-state";
import { notifyEditorOfSizeChange } from "../block-widgets/utils";

const EMBED_MEDIA_CLASS = "cm-embed-media";

const EMBED_MEDIA_THEME = EditorView.baseTheme({
  [`.${EMBED_MEDIA_CLASS}`]: {
    display: "block",
    margin: "0.75em 0",
    position: "relative",
  },
  [`.${EMBED_MEDIA_CLASS} img`]: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    objectFit: "contain",
    borderRadius: "var(--sat-layout-radius-md, 8px)",
    border: "1px solid var(--sat-layout-border)",
  },
  [`.${EMBED_MEDIA_CLASS} audio`]: {
    display: "block",
    width: "100%",
  },
  [`.${EMBED_MEDIA_CLASS} video`]: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    borderRadius: "var(--sat-layout-radius-md, 8px)",
    border: "1px solid var(--sat-layout-border)",
  },
  [`.${EMBED_MEDIA_CLASS} iframe`]: {
    display: "block",
    width: "100%",
    height: "70vh",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-layout-radius-md, 8px)",
  },
  [`.${EMBED_MEDIA_CLASS} .cm-embed-fallback`]: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "2px 8px",
    borderRadius: "4px",
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-muted)",
    fontSize: "0.85em",
  },
});

/**
 * Widget kind for a resolved embed target.
 *
 * A URL only arrives here for formats whose `surface` is `in-app` (the host's
 * `resolveAsset` gate) — `mp4`/`mkv`/`tiff` never reach this function, so the
 * `other`/`document` fallback is unreachable in practice and only exists to
 * keep the return type closed.
 */
function mediaKind(target: string): "image" | "audio" | "video" | "pdf" {
  const kind = classifyMediaExtension(extensionOf(target));
  if (kind === "other" || kind === "document") return "image";
  return kind;
}

export class EmbedMediaWidget extends WidgetType {
  constructor(
    private readonly url: string,
    private readonly target: string,
    public from?: number,
    public to?: number,
    private readonly isLive: boolean = true,
  ) {
    super();
  }

  eq(other: EmbedMediaWidget): boolean {
    if (
      this.url !== other.url ||
      this.target !== other.target ||
      this.isLive !== other.isLive
    ) {
      return false;
    }
    this.from = other.from;
    this.to = other.to;
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = EMBED_MEDIA_CLASS;

    if (this.isLive && this.from !== undefined && this.to !== undefined) {
      const codeBtn = createCodeToggleButton(view, (v) => {
        const from = this.from ?? 0;
        const to = this.to ?? from;
        v.dispatch({
          effects: setEmbedRawMode.of({ from, to }),
          selection: { anchor: from },
        });
      });
      wrapper.appendChild(codeBtn);
    }

    const kind = mediaKind(this.target);
    switch (kind) {
      case "audio": {
        const el = document.createElement("audio");
        el.controls = true;
        el.src = this.url;
        wrapper.appendChild(el);
        break;
      }
      case "video": {
        const el = document.createElement("video");
        el.controls = true;
        el.src = this.url;
        wrapper.appendChild(el);
        break;
      }
      case "pdf": {
        const el = document.createElement("iframe");
        el.src = this.url;
        el.title = this.target;
        wrapper.appendChild(el);
        break;
      }
      default: {
        const el = document.createElement("img");
        el.src = this.url;
        el.alt = this.target;
        el.loading = "lazy";
        el.onload = () => notifyEditorOfSizeChange(wrapper, view);
        wrapper.appendChild(el);
        break;
      }
    }

    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/**
 * Build the real-media widget for a resolved embed. Shared by the reading-mode
 * plugin (below) and the live-preview walk (`preview/embeds.ts`) so both
 * surfaces render the same media element for the same `![[target]]` (ADR-027).
 */
export function buildEmbedWidget(
  url: string,
  target: string,
  from?: number,
  to?: number,
  isLive: boolean = true,
): WidgetType {
  return new EmbedMediaWidget(url, target, from, to, isLive);
}

class EmbedFallbackWidget extends WidgetType {
  constructor(private readonly target: string) {
    super();
  }

  eq(other: EmbedFallbackWidget): boolean {
    return this.target === other.target;
  }

  toDOM(): HTMLElement {
    const fallback = document.createElement("span");
    fallback.className = "cm-embed-fallback";
    fallback.textContent = `⚠ ${this.target}`;
    return fallback;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class EmbedMediaPlugin implements PluginValue {
  decorations: DecorationSet = Decoration.none;

  constructor(view: EditorView) {
    this.decorations = this.buildDecorations(view);
  }

  update(update: ViewUpdate) {
    if (update.docChanged) {
      this.decorations = this.buildDecorations(update.view);
    }
  }

  buildDecorations(view: EditorView): DecorationSet {
    const resolveAsset = view.state.facet(resolveAssetFacet);
    if (!resolveAsset) return Decoration.none;

    const deco: Array<{ from: number; to: number; value: Decoration }> = [];

    for (const { from, to, target } of scanEmbedWikiLinks(view)) {
      if (from >= to) continue;
      if (isEmbedInRawMode(view.state, from, to)) continue;
      const url = resolveAsset(target);
      if (!url) {
        deco.push(
          Decoration.replace({
            widget: new EmbedFallbackWidget(target),
            inclusive: true,
          }).range(from, to),
        );
        continue;
      }

      deco.push(
        Decoration.replace({
          widget: new EmbedMediaWidget(url, target, from, to, false),
          inclusive: true,
        }).range(from, to),
      );
    }

    return Decoration.set(deco, true);
  }
}

/** Reading-mode embed plugin — resolves `![[file]]` to actual media.
 * Requires `resolveAssetFacet` to be provided. */
export const embedMediaPlugin = ViewPlugin.fromClass(EmbedMediaPlugin, {
  decorations: (v) => v.decorations,
});

export { EMBED_MEDIA_THEME };
