import { createSignalStore, type SignalStore } from "@workspace/utils/pure";

export interface VaultSwitchSnapshot {
  isSwitching: boolean;
  targetVaultPath: string | null;
  statusMessage: string;
  errorMessage: string | null;
}

export interface VaultSwitchState extends VaultSwitchSnapshot {
  startSwitch: (path: string) => void;
  setStatus: (message: string) => void;
  setError: (message: string | null) => void;
  dismissError: () => void;
  finishSwitch: () => void;
}

export type VaultSwitchStore = SignalStore<VaultSwitchState>;

export function createVaultSwitchStore(
  onDismissError?: () => void,
): VaultSwitchStore {
  return createSignalStore<VaultSwitchState>((set) => ({
    isSwitching: false,
    targetVaultPath: null,
    statusMessage: "",
    errorMessage: null,
    startSwitch: (path: string) =>
      set({
        isSwitching: true,
        targetVaultPath: path,
        statusMessage: "Saving workspace…",
        errorMessage: null,
      }),
    setStatus: (statusMessage: string) => set({ statusMessage }),
    setError: (errorMessage: string | null) => set({ errorMessage }),
    dismissError: () => {
      onDismissError?.();
      set({ errorMessage: null });
    },
    finishSwitch: () =>
      set({ isSwitching: false, targetVaultPath: null, statusMessage: "" }),
  }));
}
