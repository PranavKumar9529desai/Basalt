/**
 * Bounded render cache for note embeds, keyed by resolved path, subpath and a
 * content revision derived from the pulled text.
 *
 * The revision is a fingerprint of the canonical text itself, so an edit
 * cannot hit an entry holding older bytes: new text is a new key. Path-scoped
 * invalidation (rename, delete, unresolved target) drops every entry of one
 * note explicitly; the LRU bound covers the entries a rename leaves
 * unreachable.
 */

/** Entries kept across every embed surface in the renderer. */
export const NOTE_EMBED_CACHE_LIMIT = 64;

const entries = new Map<string, unknown>();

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

export function readNoteEmbedCache<T>(key: string): T | undefined {
  if (!entries.has(key)) return undefined;
  const value = entries.get(key) as T;
  // Promote on hit so eviction removes the least-recently-used render.
  entries.delete(key);
  entries.set(key, value);
  return value;
}

export function writeNoteEmbedCache<T>(key: string, value: T): void {
  if (entries.has(key)) entries.delete(key);
  else if (entries.size >= NOTE_EMBED_CACHE_LIMIT) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(key, value);
}

/** Drop every revision and section of one note (rename, delete, unresolved). */
export function invalidateNoteEmbedPath(path: string): void {
  const prefix = `${path}\u0000`;
  for (const key of entries.keys()) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}

export function clearNoteEmbedCache(): void {
  entries.clear();
}
