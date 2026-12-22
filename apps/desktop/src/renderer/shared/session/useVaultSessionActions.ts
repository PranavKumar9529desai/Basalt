import { useCallback, useMemo, useState } from "react";
import {
  createNewVault,
  getDefaultVaultParent,
  pickAndSetVault as pickAndSwitchVault,
  pickVaultParent,
  type InvalidateRoute,
} from "./vaultSession";

interface UseVaultSessionActionsOptions {
  /** Route invalidator for pre-runtime callers (e.g. VaultSplash). */
  invalidateRoute?: InvalidateRoute;
}

interface UseVaultSessionActionsReturn {
  isIndexing: boolean;
  status: string | null;
  pickAndSetVault: () => Promise<void>;
  createNewVault: (parentPath: string, name: string) => Promise<boolean>;
  getDefaultVaultParent: () => Promise<string | null>;
  pickVaultParent: () => Promise<string | null>;
}

/**
 * UI state and handlers for vault open/create actions. Kept in the session
 * layer so the pre-vault VaultSplash can use it without the per-vault
 * AppRuntime or ViewServices.
 */
export function useVaultSessionActions({
  invalidateRoute,
}: UseVaultSessionActionsOptions = {}): UseVaultSessionActionsReturn {
  const [isIndexing, setIsIndexing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const pickAndSetVault = useCallback(async () => {
    try {
      let started = false;
      const opened = await pickAndSwitchVault(invalidateRoute, () => {
        started = true;
        setIsIndexing(true);
        setStatus("Indexing vault…");
      });
      if (!started) return;
      if (!opened) {
        // switchVaultOrchestrated reports failures via its boolean; surface it
        // here or the splash/status bar silently returns to idle.
        setStatus("Failed to open vault");
        return;
      }
      setStatus(null);
    } catch (err) {
      console.error("[useVaultSessionActions] set_vault failed:", err);
      setStatus(`Error: ${String(err)}`);
    } finally {
      setIsIndexing(false);
    }
  }, [invalidateRoute]);

  const createNew = useCallback(
    async (parentPath: string, name: string): Promise<boolean> => {
      try {
        setIsIndexing(true);
        setStatus("Creating and initializing vault…");
        await createNewVault(parentPath, name, invalidateRoute);
        setStatus(null);
        return true;
      } catch (err) {
        console.error("[useVaultSessionActions] create_new_vault failed:", err);
        setStatus(`Error: ${String(err)}`);
        throw err;
      } finally {
        setIsIndexing(false);
      }
    },
    [invalidateRoute],
  );

  return useMemo(
    () => ({
      isIndexing,
      status,
      pickAndSetVault,
      createNewVault: createNew,
      getDefaultVaultParent,
      pickVaultParent,
    }),
    [isIndexing, status, pickAndSetVault, createNew],
  );
}
