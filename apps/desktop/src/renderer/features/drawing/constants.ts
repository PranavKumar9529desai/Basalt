/**
 * Pure constants for the drawing leaf (zero-dependency module).
 *
 * Keeping these isolated from ExcalidrawWrapper prevents the 4 MB
 * Excalidraw vendor bundle from leaking into consumers that only need
 * the wiki-link matcher (e.g. leaf services).
 */

/** `[[target]]` / `[[target|alias]]` anywhere in a text element's content. */
export const DRAWING_WIKI_LINK_RE = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/;
