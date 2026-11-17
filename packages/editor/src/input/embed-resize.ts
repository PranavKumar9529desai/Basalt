/**
 * Embed size syntax: the one place that rewrites the width suffix of a
 * `![[target|…]]` wikilink embed or a `![alt](url)` markdown image.
 *
 * Shared by the media widget's drag handle and by the keyboard resize verbs,
 * so the two write paths cannot drift apart.
 */
import { MARKDOWN_IMAGE_RE, parseEmbedDimensions } from "./embed-utils";

/** The drag path does not write below 48px; the keyboard path shares the floor. */
export const EMBED_MIN_WIDTH = 48;

/** Keyboard resize step, matching the drag path's pixel granularity. */
export const EMBED_RESIZE_STEP = 25;

/** Width a resize starts from when the source declares none. */
export const EMBED_DEFAULT_WIDTH = 300;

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

/** Remove the width parameter from embed syntax, restoring natural size. */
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

/** Declared width of an embed's source text, or `EMBED_DEFAULT_WIDTH` when the
 *  suffix declares none (the user grows from what they see). */
export function declaredEmbedWidth(currentText: string): number {
  if (currentText.startsWith("![[") && currentText.endsWith("]]")) {
    const inner = currentText.slice(3, -2);
    const firstPipe = inner.indexOf("|");
    if (firstPipe === -1) return EMBED_DEFAULT_WIDTH;
    return (
      parseEmbedDimensions(inner.slice(firstPipe + 1)).width ??
      EMBED_DEFAULT_WIDTH
    );
  }
  const mdMatch = currentText.match(MARKDOWN_IMAGE_RE);
  if (!mdMatch) return EMBED_DEFAULT_WIDTH;
  return parseEmbedDimensions(mdMatch[1]).width ?? EMBED_DEFAULT_WIDTH;
}
