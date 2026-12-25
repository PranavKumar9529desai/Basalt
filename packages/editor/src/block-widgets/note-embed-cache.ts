/**
 * Keying and revision helpers for note embeds.
 *
 * The revision is a fingerprint of the canonical text itself, so an edit
 * produces a new key. Module-global caching has been removed; callers rely on
 * Rust reads and view/editor-lifetime state instead.
 */

/** Maximum entries for any view/editor-owned embed cache. */
export const NOTE_EMBED_CACHE_LIMIT = 64;

/** FNV-1a over UTF-16 code units: cheap, stable, and only an identity. */
export function noteEmbedRevision(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length.toString(36)}:${(hash >>> 0).toString(36)}`;
}

export function noteEmbedCacheKey(
  path: string,
  subpath: string,
  revision: string,
): string {
  // The subpath is part of the resolved identity: two sections of one note at
  // the same revision are different renders.
  return `${path}\u0000${subpath}\u0000${revision}`;
}
