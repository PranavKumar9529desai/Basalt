import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
  type PluginValue,
} from "@codemirror/view";
import { noteMeasure } from "../perf/lens/measures";
import type { EditorState } from "@codemirror/state";
import {
  openImageLightboxFacet,
  openLinkFacet,
  resolveAssetFacet,
  type LightboxImageItem,
} from "../facets";
import { basename } from "@workspace/utils";
import {
  classifyMediaExtension,
  embedFieldsFor,
  extensionOf,
  MARKDOWN_IMAGE_RE,
  parseEmbedDimensions,
  scanEmbedWikiLinks,
  type EmbedDimensions,
} from "./embed-utils";
import { createEditorCapabilities } from "../capabilities";
import { createCodeToggleButton } from "../block-widgets/code-toggle-button";
import {
  isEmbedInRawMode,
  setEmbedRawMode,
} from "./embed-state";
import { measureEmbedReserve } from "./embed-raw-spacer";
import { EMBED_SELECTED_CLASS, type EmbedField } from "./embed-contract";
import { createBoundedCache } from "../lib/cache";
import { rebuildStats } from "../perf/rebuild-stats";

const EMBED_MEDIA_CLASS = "cm-embed-media";

/** Card that stands in for an `.html` widget asset in the note. */
const HTML_CARD_CLASS = "cm-embed-html-card";

/** Box for an image whose natural size has never been seen. */
const EMBED_DEFAULT_IMAGE_HEIGHT = 200;

/** Width a keyboard resize starts from when the source declares none. */
const EMBED_DEFAULT_WIDTH = 300;

/** Keyboard resize step, matching the drag path's pixel granularity. */
const EMBED_RESIZE_STEP = 25;

/** The drag path never writes below 48px; the keyboard path shares the floor. */
const EMBED_MIN_WIDTH = 48;

/** Natural pixel size per resolved URL, learned on first load. Basalt has no
 *  renderer-side image-metadata cache, so this is the only way to reserve an
 *  image's box before the file decodes — the jump after `onload` is what makes
 *  scrolling past images feel unstable. Registered with `clearEditorCaches`
 *  (a file on disk can change), unlike the content-keyed render caches. */
const naturalSizeCache = createBoundedCache<{ width: number; height: number }>(
  256,
);

const EMBED_MEDIA_THEME = EditorView.baseTheme({
  [`.${EMBED_MEDIA_CLASS}`]: {
    display: "inline-flex",
    verticalAlign: "middle",
    maxWidth: "100%",
    width: "fit-content",
    margin: "0.25em 0.25em",
    position: "relative",
  },
  [`.${EMBED_MEDIA_CLASS} img`]: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    objectFit: "contain",
    borderRadius: "var(--sat-radius-md, 8px)",
    cursor: "zoom-in",
  },
  [`.${EMBED_MEDIA_CLASS} audio`]: {
    display: "block",
    width: "100%",
  },
  [`.${EMBED_MEDIA_CLASS} video`]: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    borderRadius: "var(--sat-radius-md, 8px)",
    border: "1px solid var(--sat-layout-border)",
  },
  [`.${EMBED_MEDIA_CLASS} iframe`]: {
    display: "block",
    width: "100%",
    height: "70vh",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md, 8px)",
  },
  // The widget card is one row: no iframe, no media element, a constant box
  // for CM6's height map. Same token set the rest of the app styles with.
  [`.${HTML_CARD_CLASS}`]: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    verticalAlign: "middle",
    maxWidth: "100%",
    padding: "3px 8px",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md, 8px)",
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-primary)",
    fontSize: "0.85em",
    lineHeight: "1.4",
    boxSizing: "border-box",
    cursor: "text",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-kind`]: {
    flexShrink: "0",
    padding: "0 5px",
    borderRadius: "4px",
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-muted)",
    fontFamily: "var(--sat-font-mono, ui-monospace, monospace)",
    fontSize: "0.85em",
    letterSpacing: "0.04em",
    textTransform: "uppercase",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-title`]: {
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-size`]: {
    flexShrink: "0",
    color: "var(--sat-text-muted)",
    fontVariantNumeric: "tabular-nums",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-action`]: {
    flexShrink: "0",
    padding: "1px 8px",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "4px",
    background: "transparent",
    color: "var(--sat-accent-primary, #3b82f6)",
    font: "inherit",
    cursor: "pointer",
  },
  [`.${HTML_CARD_CLASS} .cm-embed-html-action:hover`]: {
    backgroundColor: "var(--sat-surface-3)",
    borderColor: "var(--sat-accent-primary, #3b82f6)",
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
  [`.${EMBED_MEDIA_CLASS} .cm-embed-resize-handle`]: {
    position: "absolute",
    right: "2px",
    bottom: "2px",
    width: "14px",
    height: "14px",
    cursor: "nwse-resize",
    zIndex: "5",
    opacity: "0",
    transition: "opacity 150ms ease",
  },
  [`.${EMBED_MEDIA_CLASS}:hover .cm-embed-resize-handle, .${EMBED_MEDIA_CLASS}.is-resizing .cm-embed-resize-handle`]:
    {
      opacity: "1",
    },
  [`.${EMBED_MEDIA_CLASS} .cm-embed-resize-handle::after`]: {
    content: "''",
    position: "absolute",
    right: "3px",
    bottom: "3px",
    width: "6px",
    height: "6px",
    borderRight: "2px solid var(--sat-accent-primary, #3b82f6)",
    borderBottom: "2px solid var(--sat-accent-primary, #3b82f6)",
  },
});

/**
 * True for a widget asset. `.html` is the one format the note renders as a
 * card and the leaf renders only through `widget://`: `resolveAsset` refuses
 * it, so every call site must branch here before asking for a URL.
 */
export function isHtmlWidgetTarget(target: string): boolean {
  return extensionOf(target) === "html";
}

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
  /** Root element CM mounted for this widget, set in `toDOM` and `updateDOM`,
   *  so `resize()` can start from the width the user actually sees. */
  private dom?: HTMLElement;

  constructor(
    private readonly url: string,
    private readonly target: string,
    public from?: number,
    public to?: number,
    private readonly isLive: boolean = true,
    public readonly dimensions?: EmbedDimensions,
    /** Keyboard-selected state. Part of `eq` on purpose: a selection change
     *  then reaches `updateDOM`, which toggles the class on the reused DOM
     *  instead of rebuilding the `<img>` (a rebuild reloads the bytes). */
    private readonly selected: boolean = false,
  ) {
    super();
  }

  eq(other: EmbedMediaWidget): boolean {
    if (
      this.url !== other.url ||
      this.target !== other.target ||
      this.isLive !== other.isLive ||
      this.selected !== other.selected ||
      this.dimensions?.width !== other.dimensions?.width ||
      this.dimensions?.height !== other.dimensions?.height ||
      this.dimensions?.alt !== other.dimensions?.alt
    ) {
      return false;
    }
    this.from = other.from;
    this.to = other.to;
    return true;
  }

  updateDOM(dom: HTMLElement, _view: EditorView): boolean {
    // Identity first: the reuse pass may hand us another embed's DOM.
    if (
      dom.dataset.embedUrl !== this.url ||
      dom.dataset.embedTarget !== this.target
    ) {
      return false;
    }
    this.dom = dom;
    dom.classList.toggle(EMBED_SELECTED_CLASS, this.selected);
    const img = dom.querySelector("img");
    if (img) {
      this.applyDimensions(dom, img);
    }
    return true;
  }

  /** Source segments Enter/Tab select (`url`, `alias`, `width`). */
  fields(state: EditorState): EmbedField[] {
    return embedFieldsFor(state, this.from, this.to);
  }

  /** Space on a selected image opens the same lightbox the click path does. */
  open(view: EditorView): void {
    if (mediaKind(this.target) !== "image") return;
    const openLightbox = view.state.facet(openImageLightboxFacet);
    if (!openLightbox) return;
    const target = this.lightboxTarget(view);
    // Not listed by the collector: open nothing rather than the first image in
    // the note, which would show an unrelated picture.
    if (target.index < 0) return;
    openLightbox(target.images, target.index);
  }

  /** This embed's place in the note's image list, shared by the click and
   *  keyboard open paths so they cannot disagree (`index: -1` = not listed). */
  private lightboxTarget(view: EditorView): {
    images: LightboxImageItem[];
    index: number;
  } {
    const images = collectDocumentImages(view);
    return {
      images,
      index: images.findIndex(
        (item) => item.target === this.target || item.url === this.url,
      ),
    };
  }

  /** `+`/`-`: rewrite the size suffix by `steps` × 25px. */
  resize(view: EditorView, steps: number): boolean {
    return this.rewriteSource(view, (text) =>
      updateEmbedSyntaxWithWidth(
        text,
        Math.max(
          EMBED_MIN_WIDTH,
          Math.round(this.currentWidth() + EMBED_RESIZE_STEP * steps),
        ),
      ),
    );
  }

  /** `0`: drop the size suffix, restoring the natural size. */
  resetSize(view: EditorView): boolean {
    return this.rewriteSource(view, resetEmbedSyntaxWidth);
  }

  /** Replace the embed's whole source span with its rewritten form. The write
   *  path is shared by every size verb, so they cannot drift apart. */
  private rewriteSource(
    view: EditorView,
    rewrite: (text: string) => string,
  ): boolean {
    const span = this.span();
    if (!span) return false;
    const current = view.state.doc.sliceString(span.from, span.to);
    const updated = rewrite(current);
    if (updated === current) return false;
    view.dispatch({
      changes: { from: span.from, to: span.to, insert: updated },
      userEvent: "resize.media",
      effects: EditorView.scrollIntoView(span.from, { y: "nearest" }),
    });
    return true;
  }

  private span(): { from: number; to: number } | null {
    const { from, to } = this;
    if (from === undefined || to === undefined || from >= to) return null;
    return { from, to };
  }

  /** Declared width wins; otherwise the rendered width (what the user sees is
   *  what the next `+` grows from), then the drag path's 300px default. */
  private currentWidth(): number {
    if (this.dimensions?.width) return this.dimensions.width;
    const img = this.dom?.querySelector("img");
    return img?.offsetWidth || EMBED_DEFAULT_WIDTH;
  }

  private applyDimensions(wrapper: HTMLElement, img: HTMLImageElement): void {
    if (this.dimensions?.width) {
      img.setAttribute("width", String(this.dimensions.width));
      wrapper.style.width = `${this.dimensions.width}px`;
    } else {
      img.removeAttribute("width");
      wrapper.style.width = "fit-content";
    }

    if (this.dimensions?.height) {
      img.setAttribute("height", String(this.dimensions.height));
      if (this.dimensions.width) {
        wrapper.style.aspectRatio = `${this.dimensions.width} / ${this.dimensions.height}`;
      }
    } else {
      img.removeAttribute("height");
      wrapper.style.aspectRatio = "";
    }

    if (this.dimensions?.alt) {
      img.alt = this.dimensions.alt;
    }
  }

  /** Give the <img> a definite box from the size learned on a previous load so
   *  it occupies space before `onload`. Declared dimensions win; a declared
   *  width alone is scaled by the learned aspect ratio. */
  private reserveNaturalBox(wrapper: HTMLElement, img: HTMLImageElement): void {
    if (this.dimensions?.height) return;
    const natural = naturalSizeCache.get(this.url);
    if (!natural) return;
    const width = this.dimensions?.width ?? natural.width;
    const height = Math.max(
      1,
      Math.round(
        this.dimensions?.width
          ? (natural.height * width) / natural.width
          : natural.height,
      ),
    );
    img.setAttribute("width", String(width));
    img.setAttribute("height", String(height));
    img.style.height = "auto";
    wrapper.style.aspectRatio = `${width} / ${height}`;
  }
  /** Pre-mount estimate. The widget is built inside a StateField (no view), so
   *  declared dimensions or a size learned on a previous load are the only
   *  facts available; otherwise a typical box. A declared width scales the
   *  learned aspect ratio — a 3000px-wide photo rendered at 300px is not 3000px
   *  tall. */
  get estimatedHeight(): number {
    switch (mediaKind(this.target)) {
      case "audio":
        return 44;
      case "video":
        return 360;
      case "pdf":
        return 420;
      default: {
        if (this.dimensions?.height) return this.dimensions.height;
        const natural = naturalSizeCache.get(this.url);
        if (natural && natural.width > 0 && natural.height > 0) {
          const width = this.dimensions?.width;
          return width
            ? Math.max(1, Math.round((natural.height * width) / natural.width))
            : natural.height;
        }
        return EMBED_DEFAULT_IMAGE_HEIGHT;
      }
    }
  }

  toDOM(view: EditorView): HTMLElement {
    rebuildStats.toDom += 1;
    const wrapper = document.createElement("div");
    wrapper.className = EMBED_MEDIA_CLASS;
    wrapper.dataset.embedUrl = this.url;
    wrapper.dataset.embedTarget = this.target;
    wrapper.classList.toggle(EMBED_SELECTED_CLASS, this.selected);
    this.dom = wrapper;

    if (this.isLive && this.from !== undefined && this.to !== undefined) {
      const codeBtn = createCodeToggleButton(
        createEditorCapabilities(view),
        (capabilities) => {
          const from = this.from ?? 0;
          const to = this.to ?? from;
          capabilities.dispatch({
            effects: setEmbedRawMode.of({
              from,
              to,
              ...measureEmbedReserve(view, from, to, this.estimatedHeight),
            }),
            selection: { anchor: from },
          });
        },
      );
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
        el.alt = this.dimensions?.alt || this.target;
        el.loading = "lazy";
        this.applyDimensions(wrapper, el);
        this.reserveNaturalBox(wrapper, el);
        el.onload = () => {
          if (el.naturalWidth > 0 && el.naturalHeight > 0) {
            naturalSizeCache.set(this.url, {
              width: el.naturalWidth,
              height: el.naturalHeight,
            });
            // A replaced file can have a different aspect ratio; re-derive the
            // reserved box instead of leaving the old one on the wrapper.
            this.reserveNaturalBox(wrapper, el);
          }
          // CM caches widget heights; without a re-measure the layout below the
          // image stays stale after the real size arrives.
          noteMeasure("embed-media");
          view.requestMeasure();
        };

        el.addEventListener("click", (e) => {
          if (wrapper.classList.contains("is-resizing")) return;
          const openLightbox = view.state.facet(openImageLightboxFacet);
          if (openLightbox) {
            e.preventDefault();
            e.stopPropagation();
            const target = this.lightboxTarget(view);
            if (target.index < 0) return;
            openLightbox(
              target.images,
              target.index,
              el.getBoundingClientRect(),
            );
          }
        });

        wrapper.appendChild(el);

        if (this.isLive && this.from !== undefined && this.to !== undefined) {
          const handle = document.createElement("div");
          handle.className = "cm-embed-resize-handle";
          handle.title = "Drag to resize, double-click to reset";

          handle.addEventListener("dblclick", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const from = this.from!;
            const to = this.to!;
            const curDoc = view.state.doc.sliceString(from, to);
            const resetDoc = resetEmbedSyntaxWidth(curDoc);
            if (resetDoc !== curDoc) {
              view.dispatch({
                changes: { from, to, insert: resetDoc },
                userEvent: "resize.media",
              });
            }
          });

          handle.addEventListener("pointerdown", (downEv: PointerEvent) => {
            downEv.preventDefault();
            downEv.stopPropagation();
            try {
              handle.setPointerCapture(downEv.pointerId);
            } catch {}

            const startX = downEv.clientX;
            const startWidth = el.offsetWidth || this.dimensions?.width || 300;
            const startHeight =
              el.offsetHeight || this.dimensions?.height || 200;
            const aspectRatio = startWidth / (startHeight || 1);
            wrapper.classList.add("is-resizing");
            let currentWidth = startWidth;

            const onPointerMove = (moveEv: PointerEvent) => {
              const delta = moveEv.clientX - startX;
              currentWidth = Math.max(
                EMBED_MIN_WIDTH,
                Math.round(startWidth + delta),
              );
              wrapper.style.width = `${currentWidth}px`;
              el.setAttribute("width", String(currentWidth));
              wrapper.style.aspectRatio = String(aspectRatio);
            };

            const onPointerUp = (upEv: PointerEvent) => {
              try {
                handle.releasePointerCapture(upEv.pointerId);
              } catch {}
              handle.removeEventListener("pointermove", onPointerMove);
              handle.removeEventListener("pointerup", onPointerUp);
              handle.removeEventListener("pointercancel", onPointerUp);
              wrapper.classList.remove("is-resizing");

              if (
                this.from !== undefined &&
                this.to !== undefined &&
                currentWidth !== startWidth
              ) {
                const from = this.from;
                const to = this.to;
                const curDoc = view.state.doc.sliceString(from, to);
                const updatedDoc = updateEmbedSyntaxWithWidth(
                  curDoc,
                  currentWidth,
                );
                if (updatedDoc !== curDoc) {
                  view.dispatch({
                    changes: { from, to, insert: updatedDoc },
                    userEvent: "resize.media",
                  });
                }
              }
            };

            handle.addEventListener("pointermove", onPointerMove);
            handle.addEventListener("pointerup", onPointerUp);
            handle.addEventListener("pointercancel", onPointerUp);
          });

          wrapper.appendChild(handle);
        }
        break;
      }
    }

    return wrapper;
  }

  ignoreEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(".cm-embed-resize-handle, .cm-code-toggle-button, img")
    ) {
      return true;
    }
    return true;
  }
}

/**
 * Card for an `.html` widget asset (`![[widget.html|Title]]`).
 *
 * Deliberately not a media element and never an iframe: the note holds a
 * one-row, native-DOM card (no React inside widgets — the keystroke path stays
 * React-free) styled with `--sat-*` tokens. Its single action hands the target
 * to the existing open-file path, where the asset leaf mounts the sandboxed
 * frame. Pasting a document never runs it; only this explicit action does.
 */
export class EmbedHtmlCardWidget extends WidgetType {
  constructor(
    private readonly target: string,
    public from?: number,
    public to?: number,
    private readonly isLive: boolean = true,
    private readonly dimensions?: EmbedDimensions,
  ) {
    super();
  }

  eq(other: EmbedHtmlCardWidget): boolean {
    if (
      this.target !== other.target ||
      this.isLive !== other.isLive ||
      this.dimensions?.width !== other.dimensions?.width ||
      this.dimensions?.height !== other.dimensions?.height ||
      this.dimensions?.alt !== other.dimensions?.alt
    ) {
      return false;
    }
    this.from = other.from;
    this.to = other.to;
    return true;
  }

  /** One row, constant height: CM6's height map never re-measures the card. */
  get estimatedHeight(): number {
    return 30;
  }

  toDOM(view: EditorView): HTMLElement {
    rebuildStats.toDom += 1;

    const title = this.dimensions?.alt || basename(this.target) || this.target;
    const card = document.createElement("div");
    card.className = HTML_CARD_CLASS;
    card.dataset.embedTarget = this.target;
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", `HTML widget: ${title}`);

    const kind = document.createElement("span");
    kind.className = "cm-embed-html-kind";
    kind.textContent = "HTML";

    const label = document.createElement("span");
    label.className = "cm-embed-html-title";
    label.textContent = title;
    label.title = this.target;

    const size = document.createElement("span");
    size.className = "cm-embed-html-size";
    size.textContent = this.dimensions?.width
      ? this.dimensions.height
        ? `${this.dimensions.width} × ${this.dimensions.height}`
        : `${this.dimensions.width}px`
      : "";
    size.hidden = !size.textContent;

    const action = document.createElement("button");
    action.type = "button";
    action.className = "cm-embed-html-action";
    action.textContent = "Open";
    action.title = "Open in the sandboxed widget view";
    action.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Existing open-file path: the asset leaf routes `.html` to the widget
      // view. The leaf mints its `widget://` URL; this card only opens the path.
      // (`host_widget_mint`) and mounts the sandboxed frame. This card never
      // holds, requests or fabricates a URL — no `asset://`, no `widget://`.
      view.state.facet(openLinkFacet)?.(this.target);
    });

    if (this.isLive) {
      card.addEventListener("click", (event) => {
        if (
          (event.target as HTMLElement | null)?.closest(".cm-embed-html-action")
        ) {
          return;
        }
        // Cursor-aware reveal: parking the caret inside the embed span lets
        // live preview paint the raw `![[…]]` source, same as the html-block
        // widget. Reading mode has no raw state, so it stays click-inert.
        if (this.from === undefined) return;
        view.dispatch({ selection: { anchor: this.from } });
        view.focus();
      });
    }

    card.append(kind, label, size, action);
    return card;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** Surface options for `buildEmbedWidget`: the three flags a caller varies,
 *  named so a bare `true` at a call site cannot land in the wrong slot. */
export interface EmbedWidgetInit {
  /** Live preview (true, default) vs the reading-mode plugin (false): the
   *  live surface adds the raw-source toggle and the drag handle. */
  isLive?: boolean;
  dimensions?: EmbedDimensions;
  selected?: boolean;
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
  init: EmbedWidgetInit = {},
): WidgetType {
  return new EmbedMediaWidget(
    url,
    target,
    from,
    to,
    init.isLive ?? true,
    init.dimensions,
    init.selected ?? false,
  );
}

/** Update markdown embed syntax (`![[img|...]]` or `![alt](url)`) with a new width. */
export function updateEmbedSyntaxWithWidth(
  currentText: string,
  newWidth: number,
): string {
  if (currentText.startsWith("![[") && currentText.endsWith("]]")) {
    const inner = currentText.slice(3, -2);
    const firstPipe = inner.indexOf("|");
    const target = firstPipe === -1 ? inner : inner.slice(0, firstPipe);
    const suffix = firstPipe === -1 ? "" : inner.slice(firstPipe + 1);
    const dims = parseEmbedDimensions(suffix);
    if (dims.alt) {
      return `![[${target}|${dims.alt}|${newWidth}]]`;
    }
    return `![[${target}|${newWidth}]]`;
  }

  const mdMatch = currentText.match(MARKDOWN_IMAGE_RE);
  if (mdMatch) {
    const rawAlt = mdMatch[1];
    const target = mdMatch[2];
    const titlePart = mdMatch[3] ? ` "${mdMatch[3]}"` : "";
    const dims = parseEmbedDimensions(rawAlt);
    if (dims.alt) {
      return `![${dims.alt}|${newWidth}](${target}${titlePart})`;
    }
    return `![${newWidth}](${target}${titlePart})`;
  }

  return currentText;
}

/** Remove width parameter from markdown embed syntax, restoring natural size. */
export function resetEmbedSyntaxWidth(currentText: string): string {
  if (currentText.startsWith("![[") && currentText.endsWith("]]")) {
    const inner = currentText.slice(3, -2);
    const firstPipe = inner.indexOf("|");
    if (firstPipe === -1) return currentText;
    const target = inner.slice(0, firstPipe);
    const suffix = inner.slice(firstPipe + 1);
    const dims = parseEmbedDimensions(suffix);
    if (dims.alt) {
      return `![[${target}|${dims.alt}]]`;
    }
    return `![[${target}]]`;
  }

  const mdMatch = currentText.match(MARKDOWN_IMAGE_RE);
  if (mdMatch) {
    const rawAlt = mdMatch[1];
    const target = mdMatch[2];
    const titlePart = mdMatch[3] ? ` "${mdMatch[3]}"` : "";
    const dims = parseEmbedDimensions(rawAlt);
    if (dims.alt) {
      return `![${dims.alt}](${target}${titlePart})`;
    }
    return `![](${target}${titlePart})`;
  }

  return currentText;
}

const WEB_URL_RE = /^(https?:\/\/|data:|asset:\/\/|file:\/\/)/;

/** Collect all image items in document order for the Lightbox carousel. */
export function collectDocumentImages(view: EditorView): LightboxImageItem[] {
  const items: LightboxImageItem[] = [];
  const resolveAsset = view.state.facet(resolveAssetFacet);
  const docText = view.state.doc.toString();

  // 1. Wikilink embeds: ![[target|...]]
  const wikiRe = /!\[\[([^\]]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = wikiRe.exec(docText)) !== null) {
    const raw = match[1];
    const firstPipe = raw.indexOf("|");
    const targetPart = firstPipe === -1 ? raw : raw.slice(0, firstPipe);
    const target = targetPart.split("#")[0].trim();
    const dims =
      firstPipe !== -1 ? parseEmbedDimensions(raw.slice(firstPipe + 1)) : {};
    const kind = classifyMediaExtension(extensionOf(target));
    if (kind === "image") {
      const url = resolveAsset?.(target);
      if (url) {
        items.push({
          url,
          target,
          alt: dims.alt,
          title: target,
        });
      }
    }
  }

  // 2. Standard markdown images: ![alt](url)
  const mdRe = /!\[([^\]]*)\]\((\S+?)(?:\s+["']([^"']*)["'])?\)/g;
  while ((match = mdRe.exec(docText)) !== null) {
    const rawAlt = match[1];
    const target = match[2];
    const title = match[3];
    const dims = parseEmbedDimensions(rawAlt);
    const url =
      resolveAsset?.(target) ?? (WEB_URL_RE.test(target) ? target : null);
    if (url) {
      items.push({
        url,
        target,
        alt: dims.alt,
        title: title || target,
      });
    }
  }

  return items;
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

    const deco: Array<{ from: number; to: number; value: Decoration }> = [];

    for (const { from, to, target, width, height, alt } of scanEmbedWikiLinks(
      view,
    )) {
      if (from >= to) continue;
      if (isEmbedInRawMode(view.state, from, to)) continue;
      if (isHtmlWidgetTarget(target)) {
        // An html asset never resolves to a URL; the card replaces the raw
        // link and its action opens the sandboxed view.
        deco.push(
          Decoration.replace({
            widget: new EmbedHtmlCardWidget(target, from, to, false, {
              width,
              height,
              alt,
            }),
            inclusive: true,
          }).range(from, to),
        );
        continue;
      }
      if (!resolveAsset) continue;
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
