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
 * the non-blocking Obsidian-parity progress toast. Zero local Tauri listeners.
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
