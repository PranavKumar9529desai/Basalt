import { useCallback, useMemo } from "react";
import { RunOnceScheduler } from "@workspace/utils";
import { workingCopyRegistry } from "@workspace/views";
import { create } from "zustand";
import type { AssetFilter, AssetInfo, AuditReport } from "./types";
import {
  cleanupAssets,
  fetchAssetAudit,
  fetchAssets,
  reorganizeAssets,
} from "./lib/assetIPC";

/**
 * The batch fields this store reads. Structurally compatible with the shared
 * `VaultChangeBatchView`; declared here because features may not import
 * `shared/` (basalt/no-upward-layer-imports).
 */
export interface AssetsChangeBatch {
  truncated: boolean;
  needsAssetsRefresh: boolean;
}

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
  /** Re-derive the asset rows when a change batch says attachments moved. */
  applyVaultChanges: (batch: AssetsChangeBatch) => void;
  reset: () => void;
}

const assetsRefreshScheduler = new RunOnceScheduler(() => {
  void refreshAssets();
}, 200);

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

  applyVaultChanges: (batch) => {
    // Filters and search stay exactly where the user left them; only the
    // authoritative rows are re-read.
    if (batch.truncated || batch.needsAssetsRefresh) {
      assetsRefreshScheduler.schedule();
    }
  },

  reset: () => {
    assetsRefreshScheduler.cancel();
    storeEpoch += 1;
    refreshInFlight = null;
    refreshPending = false;
    set({ assets: [], auditReport: null, loading: false });
  },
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
 *
 * Module-level so the change-batch debounce and the AssetsBrowser share one
 * coalesced request: a watcher burst produces one read, not one per caller.
 */
let refreshInFlight: Promise<void> | null = null;
let refreshPending = false;
/** Bumped by `reset`; a read from the previous vault is discarded. */
let storeEpoch = 0;

export async function refreshAssets(): Promise<void> {
  if (refreshInFlight) {
    refreshPending = true;
    return refreshInFlight;
  }

  const epoch = storeEpoch;
  const run = async () => {
    const { setAssets, setAuditReport, setLoading } = useAssetsStore.getState();
    setLoading(true);
    try {
      do {
        refreshPending = false;
        const [assets, audit] = await Promise.all([
          fetchAssets(),
          fetchAssetAudit(),
        ]);
        if (epoch !== storeEpoch) return;
        setAssets(assets);
        setAuditReport(audit);
      } while (refreshPending && epoch === storeEpoch);
    } catch (err) {
      console.error("[assets] refresh failed:", err);
    } finally {
      if (epoch === storeEpoch) setLoading(false);
    }
  };

  const request = run();
  refreshInFlight = request;
  try {
    await request;
  } finally {
    if (refreshInFlight === request) refreshInFlight = null;
  }
}

/**
 * Actions for the AssetsBrowser. The read itself lives in `refreshAssets` so
 * non-React callers (change batches, the focus pull) use the same path.
 */
export function useAssetsActions() {
  const refresh = useCallback(() => refreshAssets(), []);

  const runCleanup = useCallback(async () => {
    try {
      const failedPaths = await workingCopyRegistry.flushAllDirty();
      if (failedPaths.length > 0) {
        console.error(
          "[assets] cleanup aborted; failed to flush dirty working copies:",
          failedPaths,
        );
        return;
      }
      await cleanupAssets();
      // Refresh after cleanup to update the list.
      await refreshAssets();
    } catch (err) {
      console.error("[assets] cleanup failed:", err);
    }
  }, []);

  const runReorganize = useCallback(async () => {
    try {
      await reorganizeAssets();
      // Refresh after reorganize to update paths + embeds.
      await refreshAssets();
    } catch (err) {
      console.error("[assets] reorganize failed:", err);
    }
  }, []);
  return { refresh, runCleanup, runReorganize };
}
