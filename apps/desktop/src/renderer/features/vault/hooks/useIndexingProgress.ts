import { useShallow } from "zustand/react/shallow";
import { useIndexingStore } from "../store";

export interface UseIndexingProgressReturn {
  isIndexing: boolean;
  total: number;
  indexed: number;
  percentage: number;
  isComplete: boolean;
  dismiss: () => void;
}

/**
 * Connects to the background vault indexing store.
 *
 * Exposes live progress (total notes, indexed count, percentage) to drive
 * the non-blocking Obsidian-parity progress toast. Subscribes to core events
 * only; no host-side listeners.
 */
export function useIndexingProgress(): UseIndexingProgressReturn {
  return useIndexingStore(
    useShallow((s) => ({
      isIndexing: s.isIndexing,
      total: s.total,
      indexed: s.indexed,
      percentage: s.percentage,
      isComplete: s.isComplete,
      dismiss: s.dismiss,
    })),
  );
}
