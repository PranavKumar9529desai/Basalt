/**
 * The one implementation of "re-fetch the vault tree".
 *
 * React-free so both the `useVaultTree` hook and the store-level
 * `refreshTree` action can call it without duplicating IPC, decoding, or the
 * in-flight coalescing rule. Coalescing lives in module scope deliberately:
 * a watcher burst must produce one scan, not one per subscriber.
 */
import type { EndpointTables } from "@workspace/platform";
import { useVaultTreeStore } from "../store";
import type { FileSortOrder } from "../types";

export interface RefreshVaultTreeOptions {
  sortOrder?: FileSortOrder;
  sortOnly?: boolean;
}

let inFlight: Promise<void> | null = null;
let pending: RefreshVaultTreeOptions | null = null;
let endpointsProvider: (() => EndpointTables) | null = null;

/** Bind the host-owned endpoint table used by tree refreshes. */
export function configureVaultTreeEndpoints(
  getEndpoints: (() => EndpointTables) | null,
): void {
  endpointsProvider = getEndpoints;
}

async function readOnce(options: RefreshVaultTreeOptions): Promise<void> {
  const args = options.sortOrder ? { sortOrder: options.sortOrder } : {};
  for (let attempt = 0; attempt < 2; attempt++) {
    const endpoints = endpointsProvider?.();
    if (!endpoints) throw new Error("Vault tree endpoints are not configured.");
    const outcome = await endpoints.bulk.get_vault_tree(args);
    if (outcome.ok) {
      const decoded = useVaultTreeStore
        .getState()
        .applyTreeBytes(outcome.value);
      if (!decoded.ok) {
        console.error("[vaultTree] get_vault_tree decode failed:", decoded.error);
      }
      return;
    }
    if (outcome.error.code === "stale_generation") continue;
    if (outcome.error.code === "core_restarted") {
      useVaultTreeStore.getState().reset();
      continue;
    }
    console.error("[vaultTree] get_vault_tree failed:", outcome.error);
    return;
  }
}

export async function refreshVaultTree(
  options: RefreshVaultTreeOptions = {},
): Promise<void> {
  if (inFlight) {
    // Coalesce concurrent requests, preserving non-sortOnly if either request is structural.
    pending = {
      sortOrder: options.sortOrder ?? pending?.sortOrder,
      sortOnly: Boolean(
        options.sortOnly && (pending ? pending.sortOnly : true),
      ),
    };
    return inFlight;
  }

  let currentOptions: RefreshVaultTreeOptions | null = options;
  const run = async () => {
    while (currentOptions) {
      const next = currentOptions;
      currentOptions = null;
      pending = null;
      try {
        await readOnce(next);
      } catch (err) {
        console.error("[vaultTree] get_vault_tree failed:", err);
      }
      if (pending) {
        currentOptions = pending;
        pending = null;
      }
    }
  };

  const request = run();
  inFlight = request;
  try {
    await request;
  } finally {
    if (inFlight === request) inFlight = null;
  }
}
