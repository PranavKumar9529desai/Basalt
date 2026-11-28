/**
 * The one implementation of "re-fetch the vault tree".
 *
 * React-free so both the `useVaultTree` hook and the store-level
 * `refreshTree` action can call it without duplicating IPC, decoding, or the
 * in-flight coalescing rule. Coalescing lives in module scope deliberately:
 * a watcher burst must produce one scan, not one per subscriber.
 */
import { bulk } from "@workspace/platform";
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
        const epoch = useVaultTreeStore.getState().treeEpoch;
        const outcome = await bulk.get_vault_tree();
        if (!outcome.ok) {
          console.error("[vaultTree] get_vault_tree failed:", outcome.error);
          continue;
        }
        if (useVaultTreeStore.getState().treeEpoch !== epoch) continue;
        useVaultTreeStore.getState().setTreeNodes(decodeBinaryTree(outcome.value));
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

