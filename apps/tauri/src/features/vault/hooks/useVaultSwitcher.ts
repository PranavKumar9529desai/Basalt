import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useRouter } from "@tanstack/react-router";
import type { VaultRegistryEntry } from "../types";

export function useVaultSwitcher(open: boolean) {
  const router = useRouter();
  const [vaults, setVaults] = useState<VaultRegistryEntry[]>([]);
  const [isSwitching, setIsSwitching] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    invoke<VaultRegistryEntry[]>("list_vaults")
      .then((list) => {
        if (!cancelled) setVaults(list);
      })
      .catch((err) => {
        console.error("[useVaultSwitcher] Failed to list vaults:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const switchVault = useCallback(
    async (path: string): Promise<boolean> => {
      setIsSwitching(true);
      try {
        await invoke("set_vault", { path });
        await router.invalidate();
        return true;
      } catch (err) {
        console.error("[useVaultSwitcher] Failed to switch vault:", err);
        return false;
      } finally {
        setIsSwitching(false);
      }
    },
    [router],
  );

  const openFolderDialog = useCallback(async (): Promise<boolean> => {
    try {
      const chosen = await invoke<string | null>("open_vault_dialog");
      if (!chosen) return false;
      setIsSwitching(true);
      await invoke("set_vault", { path: chosen });
      await router.invalidate();
      return true;
    } catch (err) {
      console.error("[useVaultSwitcher] Failed to open folder:", err);
      return false;
    } finally {
      setIsSwitching(false);
    }
  }, [router]);

  const removeVault = useCallback(async (id: string): Promise<boolean> => {
    try {
      await invoke<boolean>("remove_vault", { id });
      setVaults((prev) => prev.filter((v) => v.id !== id));
      return true;
    } catch (err) {
      console.error("[useVaultSwitcher] Failed to remove vault:", err);
      return false;
    }
  }, []);

  return {
    vaults,
    isSwitching,
    switchVault,
    openFolderDialog,
    removeVault,
  };
}
