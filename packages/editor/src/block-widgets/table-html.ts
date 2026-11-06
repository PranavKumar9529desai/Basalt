// ---------------------------------------------------------------------------
// HTML rendering helpers
// ---------------------------------------------------------------------------

import {
  classifyMediaExtension,
  extensionOf,
  parseEmbedDimensions,
  type EmbedDimensions,
} from "../input/embed-utils";
import { escapeHtml } from "./utils";

export type ResolveAssetFn = (target: string) => string | null;

/**
 * Decode the three entities `escapeHtml` produces so an embed target captured
 * from already-escaped cell text can be passed to `resolveAsset` verbatim.
 */
function htmlDecode(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Real media element for a resolvable `![[target]]` embed (ADR-027 part B). */
function embedMediaHtml(
  kind: "image" | "video" | "audio",
  url: string,
  name: string,
  dimensions?: EmbedDimensions,
): string {
  const attrs =
    ' class="cm-table-link cm-table-media" data-name="' +
    escapeHtml(name) +
    '"';
  switch (kind) {
    case "image": {
      const widthAttr = dimensions?.width ? ` width="${dimensions.width}"` : "";
      const heightAttr = dimensions?.height ? ` height="${dimensions.height}"` : "";
      const altText = dimensions?.alt || name;
      return `<img${attrs}${widthAttr}${heightAttr} src="${escapeHtml(url)}" alt="${escapeHtml(
        altText,
      )}" loading="lazy">`;
    }
    case "video":
      return `<video${attrs} src="${escapeHtml(
        url,
      )}" controls preload="metadata"></video>`;
    case "audio":
      return `<audio${attrs} src="${escapeHtml(url)}" controls></audio>`;
  }
}

/** Highlighted table-cell link carrying the resolved target for clicks. */
function tableLinkHtml(target: string, display: string): string {
  return `<span class="cm-table-link" data-name="${escapeHtml(
    target,
  )}">${display}</span>`;
}

/**
 * Render inline markdown: `[[wikilinks]]` (optionally `!`-prefixed media
 * embeds), **bold**, *italic*, `code`. `resolve` resolves an embed target to a
 * loadable URL; aliased links and unresolvable/non-media targets stay links.
 */
export function renderInlineCell(
  text: string,
  resolve: ResolveAssetFn | undefined,
): string {
  let result = escapeHtml(text);
  if (!result.includes("[") && !result.includes("*") && !result.includes("`")) {
    return result;
  }

  if (result.includes("[[")) {
    result = result.replace(
      /(!?)\[\[([^\]]+)\]\]/g,
      (_m, bang: string, inner: string) => {
        const firstPipe = inner.indexOf("|");
        const targetPart = firstPipe === -1 ? inner : inner.slice(0, firstPipe);
        const cleanTarget = targetPart.split("#")[0].trim();
        const suffix = firstPipe === -1 ? "" : inner.slice(firstPipe + 1);
        const dimensions = suffix ? parseEmbedDimensions(suffix) : undefined;
        const display = dimensions?.alt || suffix.trim() || cleanTarget;

        if (bang && resolve) {
          const kind = classifyMediaExtension(extensionOf(cleanTarget));
          if (kind === "image" || kind === "video" || kind === "audio") {
            const url = resolve(htmlDecode(cleanTarget));
            if (url) {
              return embedMediaHtml(kind, url, cleanTarget, dimensions);
            }
          }
        }
        return tableLinkHtml(cleanTarget, display);
      },
    );
  }

  // **bold**
  if (result.includes("**")) {
    result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }
  // *italic*
  if (result.includes("*")) {
    result = result.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }
  // `code`
  if (result.includes("`")) {
    result = result.replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  return result;
}
