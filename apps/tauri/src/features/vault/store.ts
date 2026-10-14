import { create } from "zustand";

interface FileRecoveryModalStore {
  isOpen: boolean;
  initialPath: string | null;
  open: (path?: string | null) => void;
  close: () => void;
}

export const useFileRecoveryModalStore = create<FileRecoveryModalStore>()((set) => ({
  isOpen: false,
  initialPath: null,
  open: (path = null) => set({ isOpen: true, initialPath: path }),
  close: () => set({ isOpen: false, initialPath: null }),
}));

interface VaultSwitcherStore {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

export const useVaultSwitcherStore = create<VaultSwitcherStore>()((set) => ({
  isOpen: false,
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
}));
