import type { SearchChangeBatch } from "../types";

/** One coalesced freshness payload: unioned changed paths + truncation. */
export interface FreshnessFlush {
  paths: Set<string>;
  truncated: boolean;
}

/**
 * Coalesce typed-batch views into one debounced flush. Ingress emits
 * several views of one batch (changed + typed sub-events), so paths union
 * here and a single trailing flush applies them. A truncated batch (or a
 * revalidated/indexing signal mapped to one) clears the preview cache
 * instead of trusting a capped path list.
 */
export function createFreshnessCoalescer(
  onFlush: (flush: FreshnessFlush) => void,
  debounceMs: number,
) {
  let pendingPaths = new Set<string>();
  let pendingTruncated = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = (): void => {
    timer = null;
    const payload: FreshnessFlush = {
      paths: pendingPaths,
      truncated: pendingTruncated,
    };
    pendingPaths = new Set<string>();
    pendingTruncated = false;
    onFlush(payload);
  };

  return {
    apply(batch: SearchChangeBatch): void {
      if (batch.truncated) pendingTruncated = true;
      const paths =
        batch.paths ?? batch.changes?.map((change) => change.path);
      if (paths) {
        for (const path of paths) pendingPaths.add(path);
      }
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
    },
    cancel(): void {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pendingPaths = new Set<string>();
      pendingTruncated = false;
    },
  };
}

/**
 * Drop changed paths from the preview cache (all of it when truncated).
 * Returns the same record reference when nothing was evicted.
 */
export function evictChangedPaths(
  cache: Record<string, string>,
  paths: ReadonlySet<string>,
  truncated: boolean,
): Record<string, string> {
  if (truncated) return {};
  let evicted = false;
  const next: Record<string, string> = {};
  for (const [path, text] of Object.entries(cache)) {
    if (paths.has(path)) evicted = true;
    else next[path] = text;
  }
  return evicted ? next : cache;
}
