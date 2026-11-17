import { useState, useEffect, useCallback } from "react";
import { invoke } from "@workspace/platform";
import type { VaultRegistryEntry } from "../types";

export function useVaultSwitcher(
  open: boolean,
  onSwitchVault: (path: string) => Promise<boolean>,
) {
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
        return await onSwitchVault(path);
      } catch (err) {
        console.error("[useVaultSwitcher] Failed to switch vault:", err);
        return false;
      } finally {
        setIsSwitching(false);
      }
    },
    [onSwitchVault],
  );

  return {
    vaults,
    isSwitching,
    switchVault,
  };
}
