/**
 * Invalidation signal for the mermaid render caches.
 *
 * The caches themselves stay with the widget that owns them; this module holds
 * only the version counter and the clear fan-out, so the boot path can clear
 * them without importing the editor runtime.
 */
const clearListeners = new Set<() => void>();

let version = 0;

/** Bumped on clear so diagram identities change and mounted widgets rebuild. */
export function mermaidCacheVersion(): number {
  return version;
}

export function clearMermaidCache(): void {
  version += 1;
  for (const clear of clearListeners) clear();
}

/** Register a cache's clear routine; called when its module evaluates. */
export function onMermaidCacheClear(clear: () => void): void {
  clearListeners.add(clear);
}
