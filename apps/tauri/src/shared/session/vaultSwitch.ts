import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { editorControllerRegistry, useActiveNoteStore } from "../../features/editor";
import { flushWorkspaceSaveNow } from "../workspacePersistence";
import { invalidateRouter } from "../routerInvalidator";
import type { BootResult } from "../../features/vault";

export interface VaultSwitchState {
  isSwitching: boolean;
  targetVaultPath: string | null;
  statusMessage: string;
  startSwitch: (path: string) => void;
  setStatus: (message: string) => void;
  finishSwitch: () => void;
}

export const useVaultSwitchStore = create<VaultSwitchState>()((set) => ({
  isSwitching: false,
  targetVaultPath: null,
  statusMessage: "",
  startSwitch: (path: string) =>
    set({ isSwitching: true, targetVaultPath: path, statusMessage: "Saving workspace…" }),
  setStatus: (statusMessage: string) => set({ statusMessage }),
  finishSwitch: () =>
    set({ isSwitching: false, targetVaultPath: null, statusMessage: "" }),
}));

/**
 * Orchestrates a complete, safe vault switch with pre-drain flushing:
 * 1. Locks UI with the transition overlay immediately.
 * 2. Flushes dirty editor tabs to disk for the current vault.
 * 3. Flushes workspace snapshot (tabs, pinned, docks) for the current vault.
 * 4. Resets active note store so old note metadata doesn't bleed into the new vault.
 * 5. Calls Rust `set_vault` to swap the session pointer.
 * 6. Triggers router invalidation to hydrate the new vault under the curtain.
 * 7. Fades out the transition overlay.
 */
export async function switchVaultOrchestrated(
  targetPath: string,
  invalidateFn: () => Promise<unknown> | void = invalidateRouter,
): Promise<boolean> {
  const store = useVaultSwitchStore.getState();
  store.startSwitch(targetPath);

  try {
    store.setStatus("Saving workspace…");
    await editorControllerRegistry.flushAllDirty();
    await flushWorkspaceSaveNow();
    useActiveNoteStore.getState().setActiveNote(null);

    store.setStatus("Loading vault cache…");
    await invoke<BootResult>("set_vault", { path: targetPath });

    store.setStatus("Hydrating workspace…");
    await invalidateFn();

    return true;
  } catch (err) {
    console.error("[vaultSwitch] Failed to switch vault:", err);
    return false;
  } finally {
    store.finishSwitch();
  }
}
