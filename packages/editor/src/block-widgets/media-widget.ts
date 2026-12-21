/**
 * Media embeds as a block widget — `![[image.png|700]]`, `![[clip.mp4]]`,
 * `![[doc.pdf]]`, `![alt](image.png)`.
 *
 * The beside-source reveal is the kernel's `previewWhileEditing`, the same
 * mechanism the math block uses: while the caret touches the embed the raw
 * source stays on screen and this spec mounts a second copy with
 * `source.revealed` set, directly below the line. The revealed copy drops the
 * hover chrome, so editing happens against the source while the rendered media
 * stays visible.
 *
 * Chrome is one container with two actions, Obsidian's layout: source (moves
 * the caret onto the URL segment, which is what triggers the reveal) and zoom
 * (images only). Resizing writes the width back into the markdown.
 */
import { EditorView } from "@codemirror/view";
import type {
  BlockHost,
  BlockSource,
  BlockUi,
  BlockWidgetSpec,
  Mounted,
} from "./contract";
import { createBoundedCache } from "../lib/cache";
import { noteMeasure } from "../perf/lens/measures";
import {
  classifyMediaExtension,
  embedFieldRanges,
  extensionOf,
  MARKDOWN_IMAGE_RE,
  parseEmbedDimensions,
  type EmbedDimensions,
} from "../input/embed-utils";
import {
  EMBED_MIN_WIDTH,
  resetEmbedSyntaxWidth,
  updateEmbedSyntaxWithWidth,
} from "../input/embed-resize";
import { parseWikiLinkTarget } from "../syntax/wiki-target";
import { createIconSvg } from "@workspace/ui/components/icons";

export type MediaKind = "image" | "audio" | "video" | "pdf";

const REMOTE_RE = /^https?:\/\//i;
const ABSOLUTE_MEDIA_RE = /^(data:|asset:\/\/|file:\/\/)/i;

/** Box for an image whose natural size is not cached yet. */
const EMBED_DEFAULT_IMAGE_HEIGHT = 200;

/** Natural pixel size learned on first load, keyed by vault target. Basalt has
 *  no renderer-side image-metadata cache, so this is the only way to reserve an
 *  image's box before the file decodes — the jump after `onload` is what makes
 *  scrolling past images feel unstable. */
const naturalSizeCache = createBoundedCache<{ width: number; height: number }>(
  256,
);

/** A markdown image may carry its own URL. Vault targets resolve through the
 *  host, scoped to the note this surface renders (`sourcePath`) so relative
 *  (`./`, `../`) and vault-root (`/`) targets resolve like link clicks.
 *  `data:`/`asset:`/`file:` are already loadable and are not remapped. */
function mediaUrl(target: string, host?: BlockHost): string | null {
  if (ABSOLUTE_MEDIA_RE.test(target)) return target;
  return (
    host?.resolveAsset?.(target, host.sourcePath?.() ?? undefined) ?? null
  );
}

function mediaKind(target: string): MediaKind | null {
  const data = /^data:(image|audio|video)\//i.exec(target);
  if (data) return data[1].toLowerCase() as MediaKind;
  const kind = classifyMediaExtension(extensionOf(target));
  return kind === "image" || kind === "audio" || kind === "video" || kind === "pdf"
    ? kind
    : null;
}

interface ParsedMedia {
  target: string;
  kind: MediaKind;
  dimensions: EmbedDimensions;
}

/** Read the embed's target/kind/size out of its source text. Both spellings go
 *  through the one wiki-target and one markdown-image grammar. */
function parseSource(source: BlockSource): ParsedMedia | null {
  if (source.info.startsWith("!")) {
    const inner = source.text.replace(/^\[\[/, "").replace(/\]\]$/, "");
    const firstPipe = inner.indexOf("|");
    const target = parseWikiLinkTarget(inner)?.path ?? "";
    if (!target) return null;
    const kind = mediaKind(target);
    if (!kind) return null;
    const suffix = firstPipe === -1 ? "" : inner.slice(firstPipe + 1);
    return { target, kind, dimensions: parseEmbedDimensions(suffix) };
  }
  const match = source.text.match(MARKDOWN_IMAGE_RE);
  if (!match) return null;
  const target = match[2];
  if (!target || REMOTE_RE.test(target)) return null;
  const kind = mediaKind(target);
  if (!kind) return null;
  const rawAlt = match[1];
  const dimensions = parseEmbedDimensions(rawAlt);
  return {
    target,
    kind,
    dimensions: {
      ...dimensions,
      alt: dimensions.alt ?? (dimensions.width ? "" : rawAlt),
    },
  };
}

function estimatedHeight(source: BlockSource): number {
  const parsed = parseSource(source);
  if (!parsed) return 120;
  switch (parsed.kind) {
    case "audio":
      return 44;
    case "video":
      return 360;
    case "pdf":
      return 420;
    default: {
      const { dimensions } = parsed;
      if (dimensions.height) return dimensions.height;
      const natural = naturalSizeCache.get(parsed.target);
      if (natural && natural.width > 0 && natural.height > 0) {
        const width = dimensions.width;
        return width
          ? Math.max(1, Math.round((natural.height * width) / natural.width))
          : natural.height;
      }
      return EMBED_DEFAULT_IMAGE_HEIGHT;
    }
  }
}

/** Declared width wins; otherwise the source's default, then the rendered box. */
function applyDimensions(
  wrapper: HTMLElement,
  img: HTMLImageElement,
  dimensions: EmbedDimensions,
): void {
  if (dimensions.width) {
    img.setAttribute("width", String(dimensions.width));
    wrapper.style.width = `${dimensions.width}px`;
  } else {
    img.removeAttribute("width");
    wrapper.style.width = "fit-content";
  }

  if (dimensions.height) {
    img.setAttribute("height", String(dimensions.height));
    if (dimensions.width) {
      wrapper.style.aspectRatio = `${dimensions.width} / ${dimensions.height}`;
    }
  } else {
    img.removeAttribute("height");
    wrapper.style.aspectRatio = "";
  }

  if (dimensions.alt) {
    img.alt = dimensions.alt;
  }
}

/** Give the <img> a definite box from the size learned on a previous load so it
 *  occupies space before `onload`. Declared dimensions win; a declared width
 *  alone is scaled by the learned aspect ratio. */
function reserveNaturalBox(
  wrapper: HTMLElement,
  img: HTMLImageElement,
  target: string,
  dimensions: EmbedDimensions,
): void {
  if (dimensions.height) return;
  const natural = naturalSizeCache.get(target);
  if (!natural || natural.width <= 0 || natural.height <= 0) return;
  const width = dimensions.width ?? natural.width;
  const height = Math.max(
    1,
    Math.round((natural.height * width) / natural.width),
  );
  img.setAttribute("width", String(width));
  img.setAttribute("height", String(height));
  img.style.height = "auto";
  wrapper.style.aspectRatio = `${width} / ${height}`;
}

/** Replace the embed's own source text in place. `ui.edit` is block-relative
 *  and bounded to the block, so it cannot touch neighbouring text. */
function rewriteSource(
  source: BlockSource,
  ui: BlockUi<null>,
  fullText: string,
): void {
  // The kernel source excludes the `!` of a wikilink embed; keep it out of the
  // in-place replacement.
  const insert = source.info.startsWith("!") ? fullText.slice(1) : fullText;
  ui.edit({ from: 0, to: source.text.length, insert, expect: source.text });
}

function isImageMediaSource(source: BlockSource): boolean {
  return parseSource(source)?.kind === "image";
}

function buildChrome(
  parsed: ParsedMedia,
  source: BlockSource,
  ui: BlockUi<null>,
  imageEl: HTMLImageElement | null,
  wrapper: HTMLElement,
): HTMLElement {
  const actions = document.createElement("div");
  actions.className = "cm-embed-actions";

  const sourceBtn = document.createElement("button");
  sourceBtn.type = "button";
  sourceBtn.className = "cm-embed-action cm-embed-action-source";
  sourceBtn.title = "Edit this block";
  sourceBtn.setAttribute("aria-label", "Edit this block");
  sourceBtn.replaceChildren(
    createIconSvg("code-2", { size: 14, stroke: 2 }) ??
      document.createDocumentFragment(),
  );
  sourceBtn.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (parsed.kind === "image") {
      const reservedHeight =
        imageEl?.offsetHeight ||
        wrapper.offsetHeight ||
        parseSource(source)?.dimensions.height ||
        null;
      if (ui.openEditSession) {
        ui.openEditSession({ reservedHeight });
      } else {
        ui.reveal(0);
      }
      return;
    }
    if (ui.openEditSession) {
      ui.openEditSession();
    } else {
      ui.reveal(0);
    }
  });
  actions.appendChild(sourceBtn);

  if (parsed.kind === "image" && imageEl) {
    const zoomBtn = document.createElement("button");
    zoomBtn.type = "button";
    zoomBtn.className = "cm-embed-action cm-embed-action-zoom";
    zoomBtn.title = "Zoom in";
    zoomBtn.setAttribute("aria-label", "Zoom in");
    zoomBtn.replaceChildren(
      createIconSvg("zoom-in", { size: 14, stroke: 2 }) ??
        document.createDocumentFragment(),
    );
    zoomBtn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      ui.openImage(parsed.target, imageEl.getBoundingClientRect());
    });
    actions.appendChild(zoomBtn);
  }

  return actions;
}

function buildResizeHandle(
  wrapper: HTMLElement,
  img: HTMLImageElement,
  source: BlockSource,
  ui: BlockUi<null>,
): HTMLElement {
  const handle = document.createElement("div");
  handle.className = "cm-embed-resize-handle";
  handle.title = "Drag to resize, double-click to reset";

  handle.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const full = source.info.startsWith("!")
      ? `!${source.text}`
      : source.text;
    const reset = resetEmbedSyntaxWidth(full);
    if (reset !== full) rewriteSource(source, ui, reset);
  });

  handle.addEventListener("pointerdown", (downEv: PointerEvent) => {
    downEv.preventDefault();
    downEv.stopPropagation();
    try {
      handle.setPointerCapture(downEv.pointerId);
    } catch {}

    const startX = downEv.clientX;
    const startWidth = img.offsetWidth || parseSource(source)?.dimensions.width || 300;
    const startHeight = img.offsetHeight || parseSource(source)?.dimensions.height || 200;
    const aspectRatio = startWidth / (startHeight || 1);
    wrapper.classList.add("is-resizing");
    let currentWidth = startWidth;

    const onPointerMove = (moveEv: PointerEvent) => {
      currentWidth = Math.max(
        EMBED_MIN_WIDTH,
        Math.round(startWidth + (moveEv.clientX - startX)),
      );
      wrapper.style.width = `${currentWidth}px`;
      img.setAttribute("width", String(currentWidth));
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

      if (currentWidth !== startWidth) {
        const full = source.info.startsWith("!")
          ? `!${source.text}`
          : source.text;
        const updated = updateEmbedSyntaxWithWidth(full, currentWidth);
        if (updated !== full) rewriteSource(source, ui, updated);
      }
    };

    handle.addEventListener("pointermove", onPointerMove);
    handle.addEventListener("pointerup", onPointerUp);
    handle.addEventListener("pointercancel", onPointerUp);
  });

  return handle;
}

function mountMedia(source: BlockSource, ui: BlockUi<null>): Mounted<null> {
  const parsed = parseSource(source);
  const wrapper = document.createElement("div");
  wrapper.className = "cm-embed-media";
  wrapper.dataset.embedTarget = parsed?.target ?? "";

  if (!parsed) {
    wrapper.textContent = source.text;
    return { el: wrapper };
  }

  const url = mediaUrl(parsed.target, ui.host);
  wrapper.dataset.embedUrl = url ?? "";
  if (!url) {
    const fallback = document.createElement("span");
    fallback.className = "cm-embed-fallback";
    fallback.textContent = `⚠ ${parsed.target}`;
    wrapper.appendChild(fallback);
    return { el: wrapper };
  }

  if (source.revealed) wrapper.setAttribute("aria-hidden", "true");

  const live = source.mode === "live" && !source.revealed;
  let imageEl: HTMLImageElement | null = null;

  switch (parsed.kind) {
    case "audio": {
      const el = document.createElement("audio");
      el.controls = true;
      el.src = url;
      wrapper.appendChild(el);
      break;
    }
    case "video": {
      const el = document.createElement("video");
      el.controls = true;
      el.src = url;
      wrapper.appendChild(el);
      break;
    }
    case "pdf": {
      const el = document.createElement("iframe");
      el.src = url;
      el.title = parsed.target;
      wrapper.appendChild(el);
      break;
    }
    default: {
      const el = document.createElement("img");
      el.src = url;
      el.alt = parsed.dimensions.alt || parsed.target;
      el.loading = "lazy";
      imageEl = el;
      applyDimensions(wrapper, el, parsed.dimensions);
      reserveNaturalBox(wrapper, el, parsed.target, parsed.dimensions);

      el.onload = () => {
        if (el.naturalWidth <= 0 || el.naturalHeight <= 0) return;
        naturalSizeCache.set(parsed.target, {
          width: el.naturalWidth,
          height: el.naturalHeight,
        });
        // A replaced file can have a different aspect ratio; re-derive the
        // reserved box instead of leaving the old one on the wrapper.
        reserveNaturalBox(wrapper, el, parsed.target, parsed.dimensions);
        noteMeasure("embed-media");
        ui.measure();
      };

      el.addEventListener("click", (event) => {
        if (wrapper.classList.contains("is-resizing")) return;
        event.preventDefault();
        event.stopPropagation();
        // Obsidian's image click: select first, then a click on the selected
        // image opens the viewer. The hover zoom action skips the first step.
        if (live && !ui.isSelected?.()) {
          ui.select?.();
          return;
        }
        ui.openImage(parsed.target, el.getBoundingClientRect());
      });

      wrapper.appendChild(el);
      break;
    }
  }

  if (live) {
    wrapper.addEventListener("contextmenu", (event) => {
      ui.contextMenu?.(event, parsed.kind);
    });
    wrapper.appendChild(buildChrome(parsed, source, ui, imageEl, wrapper));
    if (imageEl) {
      wrapper.appendChild(buildResizeHandle(wrapper, imageEl, source, ui));
    }
  }

  return { el: wrapper };
}

export const MEDIA_WIDGET_THEME = EditorView.baseTheme({
  ".cm-embed-media": {
    display: "inline-flex",
    verticalAlign: "middle",
    maxWidth: "100%",
    width: "fit-content",
    // Vertical rhythm as padding: CM6's height map measures border boxes and
    // ignores margins, so a vertical margin would shift clicks and arrows.
    margin: "0 0.25em",
    padding: "2px 0",
    position: "relative",
  },
  ".cm-embed-media img": {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    objectFit: "contain",
    borderRadius: "var(--sat-radius-md, 8px)",
    cursor: "zoom-in",
  },
  ".cm-embed-media audio": { display: "block", width: "100%" },
  ".cm-embed-media video": {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    borderRadius: "var(--sat-radius-md, 8px)",
    border: "1px solid var(--sat-layout-border)",
  },
  ".cm-embed-media iframe": {
    display: "block",
    width: "100%",
    height: "70vh",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md, 8px)",
  },
  ".cm-embed-media .cm-embed-fallback": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "2px 8px",
    borderRadius: "4px",
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-muted)",
    fontSize: "0.85em",
  },
  ".cm-embed-media .cm-embed-actions": {
    position: "absolute",
    top: "6px",
    right: "6px",
    display: "inline-flex",
    alignItems: "center",
    gap: "1px",
    padding: "1px",
    borderRadius: "var(--sat-radius-sm, 4px)",
    background: "var(--sat-surface-2)",
    border: "1px solid var(--sat-layout-border)",
    boxShadow: "var(--sat-shadow-md)",
    opacity: "0",
    pointerEvents: "none",
    transition: "opacity 0.15s ease",
    zIndex: "50",
  },
  ".cm-embed-media:hover .cm-embed-actions, .cm-embed-media.is-resizing .cm-embed-actions":
    {
      opacity: "1",
      pointerEvents: "auto",
    },
  "&.cm-focused .cm-embed-media.is-object-focused .cm-embed-actions, &.cm-focused .cm-embed-media.is-object-focused .cm-embed-resize-handle":
    {
      opacity: "1",
      pointerEvents: "auto",
    },
  // Obsidian-style tight subtle inset double ring on focused images only
  // (no fill tint, gated strictly on `.cm-focused`).
  "&.cm-focused .cm-embed-media.is-object-focused::after": {
    content: "''",
    position: "absolute",
    inset: "2px 0",
    borderRadius: "var(--sat-radius-md, 8px)",
    boxShadow:
      "inset 0 0 0 2px var(--sat-text-muted), inset 0 0 0 4px var(--sat-surface-0)",
    pointerEvents: "none",
    zIndex: "4",
  },
  ".cm-embed-media .cm-embed-action": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "24px",
    height: "24px",
    border: "none",
    borderRadius: "var(--sat-radius-sm, 4px)",
    background: "transparent",
    color: "var(--sat-text-muted)",
    cursor: "pointer",
    padding: "0",
  },
  ".cm-embed-media .cm-embed-action:hover": {
    background: "var(--sat-surface-3)",
    color: "var(--sat-accent-fill)",
  },
  ".cm-embed-media .cm-embed-resize-handle": {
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
  ".cm-embed-media:hover .cm-embed-resize-handle, .cm-embed-media.is-resizing .cm-embed-resize-handle":
    {
      opacity: "1",
    },
  ".cm-embed-media .cm-embed-resize-handle::after": {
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

export const mediaBlockSpec: BlockWidgetSpec<null> = {
  id: "media",
  // Local media only: unresolved targets and remote URLs keep the preview
  // handler's chip, and `.html` keeps its card.
  claim: (probe, host) => {
    if (probe.node === "WikiLink") {
      if (!probe.info.startsWith("!")) return false;
      const target = probe.info.slice(1);
      return mediaKind(target) !== null && Boolean(mediaUrl(target, host));
    }
    if (probe.node === "Image") {
      const target = probe.info;
      if (!target || REMOTE_RE.test(target)) return false;
      return mediaKind(target) !== null && Boolean(mediaUrl(target, host));
    }
    return false;
  },
  // The `!` of `![[…]]` sits outside the WikiLink node.
  span: (source) => ({
    from: source.info.startsWith("!") ? source.from - 1 : source.from,
    to: source.to,
  }),
  contentSpan: (source) => {
    const isWiki = source.info.startsWith("!");
    const fullFrom = isWiki ? source.from - 1 : source.from;
    if (!isImageMediaSource(source)) {
      return { from: fullFrom, to: source.to };
    }
    const full = isWiki ? `!${source.text}` : source.text;
    const url = embedFieldRanges(full, fullFrom).find(
      (field) => field.id === "url",
    );
    return url ? { from: url.from, to: url.to } : { from: fullFrom, to: source.to };
  },
  editTrigger: (source) => (isImageMediaSource(source) ? "explicit" : "caret"),
  editSessionKind: (source) =>
    isImageMediaSource(source) ? "image" : "media",
  inlineOnly: isImageMediaSource,
  previewWhileEditing: (source) => !isImageMediaSource(source),
  selectable: isImageMediaSource,
  events: "own",
  height: estimatedHeight,
  mount: mountMedia,
  theme: MEDIA_WIDGET_THEME,
};
