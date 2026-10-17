import { create } from "zustand";
import type {
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "./types";

interface VaultModalState {
  isRecoveryOpen: boolean;
  recoveryPath: string | null;
  isSwitcherOpen: boolean;
  openRecovery: (path?: string | null) => void;
  closeRecovery: () => void;
  openSwitcher: () => void;
  closeSwitcher: () => void;
}

export const useVaultModalStore = create<VaultModalState>()((set) => ({
  isRecoveryOpen: false,
  recoveryPath: null,
  isSwitcherOpen: false,
  openRecovery: (path = null) =>
    set({ isRecoveryOpen: true, recoveryPath: path }),
  closeRecovery: () => set({ isRecoveryOpen: false, recoveryPath: null }),
  openSwitcher: () => set({ isSwitcherOpen: true }),
  closeSwitcher: () => set({ isSwitcherOpen: false }),
}));

export interface IndexingState {
  isIndexing: boolean;
  isComplete: boolean;
  total: number;
  indexed: number;
  percentage: number;
  dismissTimer: number | null;
  setProgress: (payload: IndexingProgressPayload) => void;
  setComplete: (payload: IndexingCompletePayload) => void;
  dismiss: () => void;
  reset: () => void;
}

export const useIndexingStore = create<IndexingState>((set, get) => ({
  isIndexing: false,
  isComplete: false,
  total: 0,
  indexed: 0,
  percentage: 0,
  dismissTimer: null,

  setProgress: (p) => {
    const { dismissTimer } = get();
    clearTimeout(dismissTimer ?? undefined);

    if (p.total > 0) {
      const isComplete = p.indexed >= p.total || p.percentage >= 100;
      let timer: number | null = null;
      if (isComplete) {
        timer = setTimeout(() => {
          set({ isIndexing: false, isComplete: false, dismissTimer: null });
        }, 1500) as unknown as number;
      }
      set({
        isIndexing: true,
        isComplete,
        total: p.total,
        indexed: p.indexed,
        percentage: p.percentage,
        dismissTimer: timer,
      });
    }
  },

  setComplete: (payload) => {
    const { dismissTimer, total } = get();
    clearTimeout(dismissTimer ?? undefined);

    const timer = setTimeout(() => {
      set({ isIndexing: false, isComplete: false, dismissTimer: null });
    }, 1500) as unknown as number;

    set({
      isComplete: true,
      percentage: 100,
      total: payload.total > 0 ? payload.total : total,
      indexed: payload.total > 0 ? payload.total : total,
      dismissTimer: timer,
    });
  },

  dismiss: () => {
    const { dismissTimer } = get();
    clearTimeout(dismissTimer ?? undefined);
    set({ isIndexing: false, isComplete: false, dismissTimer: null });
  },

  reset: () => {
    const { dismissTimer } = get();
    clearTimeout(dismissTimer ?? undefined);
    set({
      isIndexing: false,
      isComplete: false,
      total: 0,
      indexed: 0,
      percentage: 0,
      dismissTimer: null,
    });
  },
}));
