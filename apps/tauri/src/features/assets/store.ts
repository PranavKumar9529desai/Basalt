import { useCallback, useMemo } from "react";
import { create } from "zustand";
import type { AssetFilter, AssetInfo, AuditReport } from "./types";
import { useAssetsIPC } from "./hooks/useAssetsIPC";

interface AssetsStore {
  assets: AssetInfo[];
  filter: AssetFilter;
  search: string;
  showDuplicatesOnly: boolean;
  showOrphansOnly: boolean;
  auditReport: AuditReport | null;
  loading: boolean;

  setFilter: (f: AssetFilter) => void;
  setSearch: (s: string) => void;
  setShowDuplicatesOnly: (v: boolean) => void;
  setShowOrphansOnly: (v: boolean) => void;
  setAssets: (a: AssetInfo[]) => void;
  setAuditReport: (r: AuditReport | null) => void;
  setLoading: (v: boolean) => void;
}

export const useAssetsStore = create<AssetsStore>()((set) => ({
  assets: [],
  filter: "all",
  search: "",
  showDuplicatesOnly: false,
  showOrphansOnly: false,
  auditReport: null,
  loading: false,

  setFilter: (filter) => set({ filter }),
  setSearch: (search) => set({ search }),
  setShowDuplicatesOnly: (showDuplicatesOnly) => set({ showDuplicatesOnly }),
  setShowOrphansOnly: (showOrphansOnly) => set({ showOrphansOnly }),
  setAssets: (assets) => set({ assets }),
  setAuditReport: (auditReport) => set({ auditReport }),
  setLoading: (loading) => set({ loading }),
}));

/**
 * Derive the filtered, searchable asset list from the store.
 *
 * Subscribes only to primitives, then memoizes the derived list on them —
 * zustand v5's `useStore` passes the selector result straight to
 * `useSyncExternalStore`, so a selector returning a fresh array on every
 * call (the old single-selector version of this hook) makes React see an
 * unstable snapshot and loop ("Maximum update depth exceeded").
 */
export function useFilteredAssets(): AssetInfo[] {
  const assets = useAssetsStore((s) => s.assets);
  const filter = useAssetsStore((s) => s.filter);
  const search = useAssetsStore((s) => s.search);
  const showDuplicatesOnly = useAssetsStore((s) => s.showDuplicatesOnly);
  const showOrphansOnly = useAssetsStore((s) => s.showOrphansOnly);

  return useMemo(
    () =>
      filterAssets(assets, filter, search, showDuplicatesOnly, showOrphansOnly),
    [assets, filter, search, showDuplicatesOnly, showOrphansOnly],
  );
}

/** Pure filter pipeline — testable, shared by the hook above. */
export function filterAssets(
  assets: AssetInfo[],
  filter: AssetFilter,
  search: string,
  showDuplicatesOnly: boolean,
  showOrphansOnly: boolean,
): AssetInfo[] {
  let list = assets;

  // Filter by type
  if (filter !== "all") {
    list = list.filter((a) => a.file_type === filter);
  }

  // Orphans only
  if (showOrphansOnly) {
    list = list.filter(
      (a) => a.embeds_by.length === 0 && a.linked_by.length === 0,
    );
  }

  // Duplicates only — group by content_hash, keep groups with >1 member
  if (showDuplicatesOnly) {
    const counts = new Map<string, number>();
    for (const a of assets) {
      if (a.content_hash) {
        counts.set(a.content_hash, (counts.get(a.content_hash) ?? 0) + 1);
      }
    }
    list = list.filter(
      (a) => a.content_hash && (counts.get(a.content_hash) ?? 0) > 1,
    );
  }

  // Search by filename
  if (search.trim()) {
    const q = search.toLowerCase();
    list = list.filter((a) => a.file_name.toLowerCase().includes(q));
  }

  return list;
}

/**
 * Load assets and audit report from the Rust backend.
 * Call from the AssetsBrowser component on mount / refresh.
 */
export function useAssetsActions() {
  const { fetchAssets, fetchAudit, cleanup, reorganize } = useAssetsIPC();
  const { setAssets, setAuditReport, setLoading } = useAssetsStore.getState();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [assets, audit] = await Promise.all([fetchAssets(), fetchAudit()]);
      setAssets(assets);
      setAuditReport(audit);
    } catch (err) {
      console.error("[assets] refresh failed:", err);
    } finally {
      setLoading(false);
    }
  }, [fetchAssets, fetchAudit, setAssets, setAuditReport, setLoading]);

  const runCleanup = useCallback(async () => {
    try {
      await cleanup();
      // Refresh after cleanup to update the list.
      await refresh();
    } catch (err) {
      console.error("[assets] cleanup failed:", err);
    }
  }, [cleanup, refresh]);

  const runReorganize = useCallback(async () => {
    try {
      await reorganize();
      // Refresh after reorganize to update paths + embeds.
      await refresh();
    } catch (err) {
      console.error("[assets] reorganize failed:", err);
    }
  }, [reorganize, refresh]);

  return { refresh, runCleanup, runReorganize };
}
