import { create } from "zustand";

/**
 * Vault-change signal for Bases leaves. The single host-event ingress lives in
 * `shared/events/AppEventBridge.ts`; this store only carries a revision, so
 * features subscribe to the bridge instead of raw host events.
 */
interface BasesVaultState {
  revision: number;
  vaultChanged: () => void;
}

export const useBasesVaultStore = create<BasesVaultState>((set) => ({
  revision: 0,
  vaultChanged: () => set((state) => ({ revision: state.revision + 1 })),
}));
