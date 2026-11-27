import { createFileRoute, defer } from "@tanstack/react-router";
import {
  coreBulk,
  invoke,
  type BootResult as WireBootResult,
} from "@workspace/platform";
import { bootstrapSession } from "../shared/session/bootstrapSession";
import { reconcileRestoredTabs } from "../shared/session/reconcileRestoredTabs";
import { ttiMark } from "../app-shell/tti";
import { WorkspaceShell } from "../app-shell";
import { decodeBinaryTree, useVaultTreeStore } from "../features/vault";
import type { BootResult, FlatTreeNode } from "../features/vault";

export interface LoaderData {
  boot: BootResult;
  treePromise: Promise<FlatTreeNode[]>;
}

/** Sidebar seed: the loader's `get_vault_tree` bytes, decoded before first
 * render so the first commit already carries the file tree. Fired in
 * parallel with `boot` — on a warm vault the cache-loader thread published
 * those bytes seconds before the invoke arrives (TTI report: bytes ready
 * ~2.6 s, invoke ~9.2 s), so this is a ~17 ms IPC round trip; on a cold
 * vault the same invoke walks. */
async function loadTreeSeed(
  bootPromise: Promise<BootResult>,
  earlyRawPromise?: Promise<ArrayBuffer | ArrayBufferView | null>,
): Promise<FlatTreeNode[]> {
  try {
    const boot = await bootPromise;
    if (!boot.vault_path) return [];
    const raw = earlyRawPromise
      ? (await earlyRawPromise) ?? (await coreBulk("get_vault_tree"))
      : await coreBulk("get_vault_tree");
    if (!raw) return [];
    const tree = decodeBinaryTree(raw);
    useVaultTreeStore.getState().setTreeNodes(tree);
    reconcileRestoredTabs(tree);
    return tree;
  } catch {
    return [];
  }
}

export const Route = createFileRoute("/")({
  loader: async (): Promise<LoaderData> => {
    ttiMark("loader_start");
    useVaultTreeStore.getState().resetTree();

    const early = (
      window as unknown as {
        __BASALT_EARLY_IPC__?: {
          bootPromise: Promise<WireBootResult | null>;
          treePromise: Promise<ArrayBuffer | ArrayBufferView | null>;
        };
      }
    ).__BASALT_EARLY_IPC__;
    delete (window as unknown as { __BASALT_EARLY_IPC__?: unknown })
      .__BASALT_EARLY_IPC__;

    const bootPromise: Promise<WireBootResult> = early?.bootPromise
      ? early.bootPromise.then((res) => res ?? invoke("boot"))
      : invoke("boot");
    const treePromise = defer(loadTreeSeed(bootPromise, early?.treePromise));

    const boot = await bootPromise;
    ttiMark("boot_resolved");

    // Pure domain hydration (ADR-077) — takes <1ms
    bootstrapSession(boot);


    return {
      boot,
      treePromise,
    };
  },

  component: WorkspaceShell,
});
