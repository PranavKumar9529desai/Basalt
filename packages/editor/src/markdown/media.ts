import {
  classifyMediaExtension,
  extensionOf,
  parseEmbedDimensions,
  type EmbedDimensions,
} from "../input/embed-utils";
import type { InlineRenderOptions } from "./context";
import { parseWikiLinkTarget } from "../syntax/wiki-target";

/**
 * Media/link elements for the static inline renderer. Class names and
 * `data-name` are contract: `preview/links.ts` navigation and the image
 * context menu look them up (`.cm-table-link`, `.cm-table-media`).
 */

function mediaElement(
  kind: "image" | "video" | "audio",
  url: string,
  name: string,
  dimensions: EmbedDimensions | undefined,
): HTMLElement {
  const tag = kind === "image" ? "img" : kind;
  const el = document.createElement(tag);
  el.className = "cm-table-link cm-table-media";
  el.setAttribute("data-name", name);
  el.setAttribute("src", url);

  if (el instanceof HTMLImageElement) {
    if (dimensions?.width) el.setAttribute("width", String(dimensions.width));
    if (dimensions?.height) el.setAttribute("height", String(dimensions.height));
    el.alt = dimensions?.alt || name;
    el.loading = "lazy";
  } else if (el instanceof HTMLMediaElement) {
    el.setAttribute("controls", "");
    el.preload = "metadata";
  }
  return el;
}

function linkElement(target: string, display: string): HTMLElement {
  const link = document.createElement("span");
  link.className = "cm-table-link";
  link.setAttribute("data-name", target);
  link.textContent = display;
  return link;
}

/**
 * `[[target|alias]]` or `![[target|dimensions]]` (the caller passes the
 * `WikiLink` slice; `embed` is true when an `EmbedMark` precedes it).
 */
export function renderWikiLink(
  source: string,
  embed: boolean,
  options: InlineRenderOptions,
): HTMLElement {
  const inner = source.slice(2, -2);
  const pipe = inner.indexOf("|");
  const suffix = pipe === -1 ? "" : inner.slice(pipe + 1);
  // Link identity is shared: alias stripping and `#subpath` belong to the one
  // wiki-target parser, never a local split.
  const parsed = parseWikiLinkTarget(inner);
  const target = parsed?.path ?? "";
  // `[[Note#Heading]]` must keep its subpath: the click payload (`data-name`)
  // is the full target, and the label falls back to it, never to a bare path.
  const rawTarget = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const dimensions = suffix ? parseEmbedDimensions(suffix) : undefined;
  const display =
    dimensions?.alt ||
    suffix.trim() ||
    rawTarget ||
    parsed?.subpath ||
    inner;

  if (embed && target) {
    const kind = classifyMediaExtension(extensionOf(target));
    if (kind === "image" || kind === "video" || kind === "audio") {
      const url = options.host?.resolveAsset?.(target);
      if (url) return mediaElement(kind, url, target, dimensions);
    }
  }
  return linkElement(rawTarget, display);
}

/** `![alt](url)` — external/relative image, not a vault embed. */
export function renderMarkdownImage(
  source: string,
  options: InlineRenderOptions,
): HTMLElement {
  const match = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(source);
  const alt = match?.[1] ?? "";
  const url = match?.[2] ?? "";
  const img = document.createElement("img");
  img.className = "cm-table-media";
  img.setAttribute("src", url);
  img.alt = alt;
  img.loading = "lazy";
  // Vault-relative targets resolve through the host; absolute URLs (http,
  // data, file) are already loadable and must not be treated as vault paths.
  const isAbsolute = /^[a-z][a-z0-9+.-]*:/i.test(url);
  const resolved = url && !isAbsolute ? options.host?.resolveAsset?.(url) : null;
  if (resolved) img.src = resolved;
  return img;
}
