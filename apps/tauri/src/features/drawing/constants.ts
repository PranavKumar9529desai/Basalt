/**
 * Pure constants for the drawing leaf (zero-dependency module).
 *
 * Keeping these isolated from ExcalidrawWrapper prevents the 4 MB
 * Excalidraw vendor bundle from leaking into consumers that only need
 * link prefixes or regex matchers (e.g. dropNote, leaf services).
 */

/** Prefix for note links set on text elements (`element.link`). */
export const DRAWING_NOTE_LINK_PREFIX = "basalt://note/" as const;

/** `[[target]]` / `[[target|alias]]` anywhere in a text element's content. */
export const DRAWING_WIKI_LINK_RE = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/;
