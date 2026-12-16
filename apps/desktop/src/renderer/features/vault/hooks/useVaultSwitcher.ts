import { useState, useEffect, useCallback } from "react";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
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
    getViewEndpoints().queries
      .list_vaults()
      .then(expectSuccess)
      .then((list) => {
        if (!cancelled)
          setVaults(
            list.map((vault) => ({
              ...vault,
              last_opened: Number(vault.last_opened),
            })),
          );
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
