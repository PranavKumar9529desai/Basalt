import { useCallback, useSyncExternalStore } from "react";

/** Structural slice of the hub vault client the indexing snapshot lives on. */
export interface IndexingSnapshotSource {
  readonly indexingSnapshot: {
    isIndexing: boolean;
    progress: { total: number; indexed: number; percentage: number } | null;
    settleEpoch: number;
  };
  subscribeIndexing(listener: () => void): () => void;
}

const EMPTY_SNAPSHOT: IndexingSnapshotSource["indexingSnapshot"] = {
  isIndexing: false,
  progress: null,
  settleEpoch: 0,
};

/**
 * Read the hub-owned indexing snapshot (ADR-0140/43): the single source
 * StatusBar, overlays and the progress toast all share.
 */
export function useIndexingSnapshot(
  vault: IndexingSnapshotSource | null | undefined,
) {
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      vault?.subscribeIndexing(onStoreChange) ?? (() => {}),
    [vault],
  );
  const getSnapshot = useCallback(
    () => vault?.indexingSnapshot ?? EMPTY_SNAPSHOT,
    [vault],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
