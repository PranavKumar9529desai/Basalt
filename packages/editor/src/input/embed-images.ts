/**
 * The note's images, in document order — the list the lightbox carousel pages
 * through. One scan shared by the media widget's click path and its keyboard
 * open path, so the two cannot disagree about an image's index.
 *
 * Regex over the flat document: the two image spellings are unambiguous and
 * the scan runs on an explicit user gesture (open image), not per keystroke.
 */
import type { EditorState } from "@codemirror/state";
import type { LightboxImageItem } from "../facets";
import {
  classifyMediaExtension,
  extensionOf,
  parseEmbedDimensions,
} from "./embed-utils";

/** Absolute URLs a markdown image may carry without vault resolution. */
const WEB_URL_RE = /^(https?:\/\/|data:|asset:\/\/|file:\/\/)/;

export function collectDocumentImages(
  state: EditorState,
  resolveAsset?: (target: string) => string | null,
): LightboxImageItem[] {
  const items: LightboxImageItem[] = [];
  const docText = state.doc.toString();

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
        items.push({ url, target, alt: dims.alt, title: target });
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
    const url = resolveAsset?.(target) ?? (WEB_URL_RE.test(target) ? target : null);
    if (url) {
      items.push({ url, target, alt: dims.alt, title: title || target });
    }
  }

  return items;
}
