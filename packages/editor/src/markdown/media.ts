import {
  classifyMediaExtension,
  extensionOf,
  parseEmbedDimensions,
  type EmbedDimensions,
} from "../input/embed-utils";
import type { InlineRenderOptions } from "./context";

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
  const targetPart = pipe === -1 ? inner : inner.slice(0, pipe);
  const suffix = pipe === -1 ? "" : inner.slice(pipe + 1);
  const cleanTarget = targetPart.split("#")[0].trim();
  const dimensions = suffix ? parseEmbedDimensions(suffix) : undefined;
  const display = dimensions?.alt || suffix.trim() || cleanTarget;

  if (embed) {
    const kind = classifyMediaExtension(extensionOf(cleanTarget));
    if (kind === "image" || kind === "video" || kind === "audio") {
      const url = options.host?.resolveAsset?.(cleanTarget);
      if (url) return mediaElement(kind, url, cleanTarget, dimensions);
    }
  }
  return linkElement(cleanTarget, display);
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
  const resolved = url ? options.host?.resolveAsset?.(url) : null;
  if (resolved) img.src = resolved;
  return img;
}
