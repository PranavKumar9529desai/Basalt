import { useCallback, useMemo, useState } from "react";
import {
  createNewVault,
  getDefaultVaultParent,
  openVaultDialog,
  pickVaultParent,
  reindexVault,
  switchVaultTo,
  type InvalidateRoute,
} from "./vaultSession";

export interface UseVaultSessionActionsOptions {
  /** Route invalidator for pre-runtime callers (e.g. VaultSplash). */
  invalidateRoute?: InvalidateRoute;
}

export interface UseVaultSessionActionsReturn {
  isIndexing: boolean;
  status: string | null;
  setStatus: (status: string | null) => void;
  pickAndSetVault: () => Promise<void>;
  reindexVault: () => Promise<void>;
  createNewVault: (parentPath: string, name: string) => Promise<boolean>;
  getDefaultVaultParent: () => Promise<string | null>;
  pickVaultParent: () => Promise<string | null>;
}

/**
 * UI state and handlers for vault open/create/reindex actions. Kept in the
 * session layer so the pre-vault VaultSplash can use it without the per-vault
 * AppRuntime or ViewServices.
 */
export function useVaultSessionActions({
  invalidateRoute,
}: UseVaultSessionActionsOptions = {}): UseVaultSessionActionsReturn {
  const [isIndexing, setIsIndexing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const pickAndSetVault = useCallback(async () => {
    try {
      const chosen = await openVaultDialog();
      if (!chosen) return;

      setIsIndexing(true);
      setStatus("Indexing vault…");

      // switchVaultOrchestrated reports failures via its boolean; surface it
      // here or the splash/status bar silently returns to idle.
      if (!(await switchVaultTo(chosen, invalidateRoute))) {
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

  const reindex = useCallback(async () => {
    try {
      setIsIndexing(true);
      setStatus("Re-indexing…");
      await reindexVault(invalidateRoute);
      setStatus(null);
    } catch (err) {
      console.error("[useVaultSessionActions] reindex_vault failed:", err);
      setStatus(`Re-index error: ${String(err)}`);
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

  const defaultParent = useCallback(async () => {
    return await getDefaultVaultParent();
  }, []);

  const pickParent = useCallback(async () => {
    return await pickVaultParent();
  }, []);

  return useMemo(
    () => ({
      isIndexing,
      status,
      setStatus,
      pickAndSetVault,
      reindexVault: reindex,
      createNewVault: createNew,
      getDefaultVaultParent: defaultParent,
      pickVaultParent: pickParent,
    }),
    [
      isIndexing,
      status,
      pickAndSetVault,
      reindex,
      createNew,
      defaultParent,
      pickParent,
    ],
  );
}
