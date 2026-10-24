import type { EditorState } from "@codemirror/state";

/**
 * Cache bookkeeping for the editor's per-pane document store.
 *
 * Keyed by DOCUMENT (its path), never by tab id. A tab id is a path snapshot
 * taken at creation and history navigation repoints it to a different
 * document, so anything keyed by id has to reconstruct "which document is
 * this?" from remembered fields — the exact inference that let a stale
 * document render under a new title. Keyed by document, the answer IS the key.
 */
export interface DocCaches<T = EditorState> {
  docs: Map<string, T>;
  dirty: Set<string>;
}

/**
 * Drop cached documents that no open tab in any pane names, flushing the dirty
 * ones first so a forced close never loses edits.
 *
 * `saveDoc` receives the document key: saves are keyed by document too, so the
 * flush lands on the file the cached text came from.
 */
export function pruneClosedDocs<T>(
  caches: DocCaches<T>,
  openPaths: Set<string>,
  saveDoc: (docKey: string) => void,
): void {
  // Deleting the current entry while iterating a Map is safe (its iterator
  // advances past removed keys), so no snapshot copy is needed.
  for (const docKey of caches.docs.keys()) {
    if (openPaths.has(docKey)) continue;
    if (caches.dirty.has(docKey)) saveDoc(docKey);
    caches.docs.delete(docKey);
    caches.dirty.delete(docKey);
  }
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
  maxDocs = 10,
): void {
  if (caches.docs.size <= maxDocs) return;
  for (const docKey of caches.docs.keys()) {
    if (caches.docs.size <= maxDocs) return;
    if (docKey === activeKey || caches.dirty.has(docKey)) continue;
    caches.docs.delete(docKey);
  }
}
