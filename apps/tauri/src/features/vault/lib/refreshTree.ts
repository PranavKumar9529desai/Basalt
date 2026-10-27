/**
 * The one implementation of "re-fetch the vault tree".
 *
 * React-free so both the `useVaultTree` hook and the store-level
 * `refreshTree` action can call it without duplicating IPC, decoding, or the
 * in-flight coalescing rule. Coalescing lives in module scope deliberately:
 * a watcher burst must produce one scan, not one per subscriber.
 */
import { invoke } from "@tauri-apps/api/core";
import { decodeBinaryTree } from "./binaryTree";
import { useVaultTreeStore } from "../store";

let inFlight: Promise<void> | null = null;
let pending = false;

export async function refreshVaultTree(): Promise<void> {
  if (inFlight) {
    // A watcher event can arrive while a scan is in progress. Remember it and
    // let the current request perform one follow-up scan instead of queueing
    // an unbounded series of identical IPC calls.
    pending = true;
    return inFlight;
  }

  const run = async () => {
    do {
      pending = false;
      try {
        const raw = await invoke<ArrayBuffer>("get_vault_tree");
        useVaultTreeStore.getState().setTreeNodes(decodeBinaryTree(raw));
      } catch (err) {
        console.error("[vaultTree] get_vault_tree failed:", err);
      }
    } while (pending);
  };

  const request = run();
  inFlight = request;
  try {
    await request;
  } finally {
    if (inFlight === request) inFlight = null;
  }
}

/** Test seam: drop the coalescing state between cases. */
export function resetVaultTreeRefreshForTests(): void {
  inFlight = null;
  pending = false;
}
