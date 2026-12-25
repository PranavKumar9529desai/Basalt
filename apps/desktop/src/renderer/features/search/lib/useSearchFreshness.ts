import { useEffect } from "react";

import type { SearchAppLike, SearchChangeBatch } from "../types";

/**
 * Subscribe the vault-scoped search service to typed vault batches (ADR-0140 §57):
 * the raw `vault:changed` batch plus its typed sub-events all feed the
 * service's debounced freshness flush (preview-cache eviction + active-query
 * re-run), and gap/indexing signals flush as truncated batches because
 * their changed paths are unknown. One subscription per mounted surface;
 * the service coalesces duplicate views of a batch.
 */
export function useSearchFreshness(
  app: SearchAppLike | null | undefined,
): void {
  useEffect(() => {
    if (!app?.search) return;
    const search = app.search;
    const apply = (batch: SearchChangeBatch) =>
      search.getState().applyVaultBatch(batch);
    const applyBlind = () =>
      apply({ truncated: true, paths: [] });
    const offs = [
      app.events.on("vault:changed", apply),
      app.events.on("vault:external-changed", apply),
      app.events.on("vault:structure-changed", apply),
      app.events.on("vault:links-changed", apply),
      app.events.on("vault:revalidated", applyBlind),
      app.events.on("vault:indexing-complete", applyBlind),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [app]);
}
