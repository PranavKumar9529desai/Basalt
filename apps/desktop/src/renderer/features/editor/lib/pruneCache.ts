import type { EditorState } from "@codemirror/state";

/**
 * Cache bookkeeping for the editor's per-pane document store.
 *
 * Keyed by DOCUMENT (its path), never by tab id. A tab id is an opaque handle
 * and history navigation repoints it to a different document, so anything
 * keyed by id has to reconstruct "which document is this?" from remembered
 * fields — the exact inference that let a stale document render under a new
 * title. Keyed by document, the answer IS the key.
 */
export interface DocCaches<T = EditorState> {
  docs: Map<string, T>;
  dirty: Set<string>;
}

export const HOT_STATE_LIMIT = 3;
export const HISTORY_RING_LIMIT = 20;
export const BODY_CACHE_LIMIT = 64 * 1024;

export interface DehydratedCaches<T = EditorState> extends DocCaches<T> {
  ring: Map<string, T>;
  bodies: Map<string, string>;
}

export function dehydrateDoc<T>(
  caches: DehydratedCaches<T>,
  key: string,
  state: T,
  bodyOf: (state: T) => string,
): void {
  const body = bodyOf(state);
  if (body.length <= BODY_CACHE_LIMIT) caches.bodies.set(key, body);
  else caches.bodies.delete(key);
  caches.ring.delete(key);
  caches.ring.set(key, state);
  while (caches.ring.size > HISTORY_RING_LIMIT) {
    caches.ring.delete(caches.ring.keys().next().value!);
  }
}

export function cacheDoc<T>(
  caches: DehydratedCaches<T>,
  docKey: string,
  state: T,
  activeKey: string | null,
  bodyOf: (state: T) => string,
): void {
  caches.docs.delete(docKey);
  caches.docs.set(docKey, state);
  evictLruDocs(caches, activeKey, HOT_STATE_LIMIT, (key, evicted) =>
    dehydrateDoc(caches, key, evicted, bodyOf),
  );
}

/**
 * Bound the cache in LRU order (Map insertion order; `showTab` re-inserts a hit
 * to keep the active document newest). The rendered document and dirty
 * documents are never evicted — evicting a dirty one would strand its edits
 * behind a cold read.
 */
export function evictLruDocs<T>(
  caches: DocCaches<T>,
  activeKey: string | null,
  maxDocs = HOT_STATE_LIMIT,
  onEvict?: (docKey: string, state: T) => void,
): void {
  if (caches.docs.size <= maxDocs) return;
  for (const [docKey, state] of caches.docs) {
    if (caches.docs.size <= maxDocs) return;
    if (docKey === activeKey || caches.dirty.has(docKey)) continue;
    caches.docs.delete(docKey);
    onEvict?.(docKey, state);
  }
}
