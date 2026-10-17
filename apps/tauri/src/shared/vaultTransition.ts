import { invoke } from "@tauri-apps/api/core";
import { basename, stemOf } from "@workspace/ui/lib/paths";
import { runWorkspaceReveal } from "@workspace/ui/lib/themeTransition";
import { create } from "zustand";
import { invalidateRouter } from "./routerInvalidator";

interface VaultTransitionState {
  isSwitching: boolean;
  vaultName: string | null;
  startSwitch: (name?: string | null) => void;
  finishSwitch: () => void;
}

export const useVaultTransitionStore = create<VaultTransitionState>((set) => ({
  isSwitching: false,
  vaultName: null,
  startSwitch: (name) => set({ isSwitching: true, vaultName: name ?? null }),
  finishSwitch: () => set({ isSwitching: false, vaultName: null }),
}));

export interface SwitchVaultOptions {
  routerInvalidate?: () => Promise<void> | void;
}

/**
 * Initiates the smooth vault switch sequence:
 * 1. Shows the "Changing Vault" loading veil with vault branding.
 * 2. Invokes backend `set_vault` and invalidates the TanStack router.
 * 3. Triggers the geometric circular workspace reveal with the glowing crest ring.
 * 4. Dismisses the veil once the animation completes.
 */
export async function switchVaultWithTransition(
  path: string,
  options?: SwitchVaultOptions,
): Promise<boolean> {
  const vaultName = stemOf(path) || basename(path) || "Vault";
  const { startSwitch, finishSwitch } = useVaultTransitionStore.getState();

  startSwitch(vaultName);

  try {
    await invoke("set_vault", { path });

    if (options?.routerInvalidate) {
      await options.routerInvalidate();
    } else {
      await invalidateRouter();
    }

    await new Promise<void>((resolve) => {
      runWorkspaceReveal(undefined, resolve);
    });

    return true;
  } catch (err) {
    console.error("[vaultTransition] Failed to switch vault:", err);
    return false;
  } finally {
    finishSwitch();
  }
}

/**
 * Opens native file chooser dialog and transitions to the selected vault.
 */
export async function pickAndSwitchVault(
  options?: SwitchVaultOptions,
): Promise<boolean> {
  try {
    const chosen = await invoke<string | null>("open_vault_dialog");
    if (!chosen) return false;
    return await switchVaultWithTransition(chosen, options);
  } catch (err) {
    console.error("[vaultTransition] Failed to open vault dialog:", err);
    return false;
  }
}
