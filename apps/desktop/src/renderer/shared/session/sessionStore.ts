import { create } from "zustand";

interface SessionState {
  vaultPath: string | null;
  setVaultPath: (vaultPath: string | null) => void;
}

let currentVaultPath: string | null = null;

export function getSessionVaultPath(): string {
  return currentVaultPath ?? "";
}

export const useSessionStore = create<SessionState>()((set) => ({
  vaultPath: null,
  setVaultPath: (vaultPath) => {
    currentVaultPath = vaultPath;
    set({ vaultPath });
  },
}));
