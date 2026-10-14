import { create } from "zustand";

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
