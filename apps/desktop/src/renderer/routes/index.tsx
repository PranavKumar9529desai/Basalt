import { createFileRoute, defer } from "@tanstack/react-router";
import {
  createEndpointTables,
  expectSuccess,
  type BootResult as WireBootResult,
  type DirectTransport,
} from "@workspace/platform";
import { getOrCreateBootTransport } from "../shared/session/bootTransport";
import { bootstrapSession } from "../shared/session/bootstrapSession";
import { takePendingBoot } from "../shared/session/vaultSwitch";
import { reconcileRestoredTabs } from "../shared/session/reconcileRestoredTabs";
import { ttiMark } from "../app-shell/tti";
import { AppShell } from "../app-shell";
import { decodeBinaryTree, useVaultTreeStore } from "../features/vault";
import type { BootResult, FlatTreeNode } from "../features/vault";

export interface LoaderData {
  boot: BootResult;
  treePromise: Promise<FlatTreeNode[]>;
}

/** Sidebar seed: the loader's `get_vault_tree` bytes, decoded before first
 * render so the first commit already carries the file tree. Fired in
 * parallel with `boot` — on a warm vault the cache-loader thread published
 * those bytes seconds before the request arrives (TTI report: bytes ready
 * ~2.6 s, request ~9.2 s), so this is a ~17 ms IPC round trip; on a cold
 * vault the same request walks. */
async function loadTreeSeed(
  bootPromise: Promise<BootResult>,
  endpoints: ReturnType<typeof createEndpointTables>,
  earlyRawPromise?: Promise<ArrayBuffer | ArrayBufferView | null>,
): Promise<FlatTreeNode[]> {
  const boot = await bootPromise;
  if (!boot.vault_path) return [];
  let raw: ArrayBuffer | ArrayBufferView | null = earlyRawPromise
    ? await earlyRawPromise
    : null;
  if (!raw) {
    const outcome = await endpoints.bulk.get_vault_tree({});
    if (!outcome.ok) {
      throw new Error(
        `[bootstrap] ${outcome.error.code}: ${outcome.error.message}`,
      );
    }
    raw = outcome.value;
  }
  const tree = decodeBinaryTree(raw);
  useVaultTreeStore.getState().setTreeNodes(tree);
  reconcileRestoredTabs(tree);
  return tree;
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
          transport?: DirectTransport;
        };
      }
    ).__BASALT_EARLY_IPC__;
    // The early-IPC entry created the one browser transport; the loader
    // reuses that instance so boot and hub traffic share one port queue.
    const transport = early?.transport ?? getOrCreateBootTransport();
    const endpoints = createEndpointTables(transport);
    delete (window as unknown as { __BASALT_EARLY_IPC__?: unknown })
      .__BASALT_EARLY_IPC__;

    const fetchBoot = (): Promise<BootResult> =>
      endpoints.queries
        .boot()
        .then(expectSuccess)
        .then((raw) => raw as unknown as BootResult);
    // A vault switch stashes the `set_vault` payload; consuming it here
    // keeps the switch to one vault-load sequence instead of a second
    // `boot` query behind the transition overlay.
    const pendingBoot = takePendingBoot();
    const bootPromise: Promise<BootResult> = pendingBoot
      ? Promise.resolve(pendingBoot as unknown as BootResult)
      : early?.bootPromise
        ? early.bootPromise.then((res) => res ?? fetchBoot())
        : fetchBoot();
    const treePromise = defer(
      loadTreeSeed(bootPromise, endpoints, early?.treePromise),
    );

    const boot = await bootPromise;
    ttiMark("boot_resolved");

    // Pure domain hydration (ADR-077) — takes <1ms
    bootstrapSession(boot);

    return {
      boot,
      treePromise,
    };
  },

  component: AppShell,
});
