import { useEffect } from "react";
import { createFileRoute, defer } from "@tanstack/react-router";
import { invoke } from "@tauri-apps/api/core";
import { ensureMediaServerUrl, bootstrapSession } from "../shared";
import { ttiMark } from "../app-shell/tti";
import {
  WorkspaceShell,
  prefetchEditorChunk,
  shouldPrefetchEditor,
} from "../app-shell";
import { decodeBinaryTree } from "../features/vault";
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
async function loadTreeSeed(): Promise<FlatTreeNode[]> {
  try {
    const raw = await invoke<ArrayBuffer>("get_vault_tree");
    return decodeBinaryTree(raw);
  } catch {
    // No vault set / IPC failure — the seed stays empty and useVaultTree's
    // `vault::stage` listener hydrates once the boot lane publishes the bytes
    // (ADR-054: state, not a timer).
    return [];
  }
}

export const Route = createFileRoute("/")({
  loader: async (): Promise<LoaderData> => {
    ttiMark("loader_start");
    const bootPromise = invoke<BootResult>("boot");
    const treePromise = defer(loadTreeSeed());

    // Fire the loopback media-server fetch in parallel — off the TTI path.
    // Vault embeds use relative paths resolved by the active root on Rust.
    void ensureMediaServerUrl();

    const boot = await bootPromise;
    ttiMark("boot_resolved");

    // Pure domain hydration (ADR-077) — takes <1ms
    bootstrapSession(boot);

    if (shouldPrefetchEditor(boot)) {
      prefetchEditorChunk();
    }

    return {
      boot,
      treePromise,
    };
  },

  pendingComponent: function PendingLoader() {
    // The static HTML splash is replaced by this spinner the moment React
    // mounts — marks the end of "Loading Basalt…" / the start of the visible
    // "Loading vault…" interval.
    useEffect(() => {
      ttiMark("pending_shown");
    }, []);
    return (
      <div className="flex flex-col items-center justify-center flex-1 gap-3 text-[var(--sat-text-muted)]">
        <div className="w-5 h-5 border-2 border-[var(--sat-text-muted)] border-t-[var(--sat-accent-primary)] rounded-full animate-spin" />
        <span className="text-sm text-[var(--sat-text-primary)]">
          Loading vault…
        </span>
      </div>
    );
  },

  component: WorkspaceShell,
});
