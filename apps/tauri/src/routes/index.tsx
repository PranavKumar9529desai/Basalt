import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { invoke } from "@tauri-apps/api/core";
import { ensureMediaServerUrl, useWorkspaceToggleStore } from "../shared";
import { ttiMark } from "../app-shell/tti";
import {
  initWorkspaceSnapshot,
  triggerWorkspaceSave,
} from "../shared/workspacePersistence";
import { Boot, prefetchEditorChunk, shouldPrefetchEditor } from "../app-shell";
import { initWorkspacePins } from "../features/editor";
import { initSettings } from "../features/settings";
import {
  restoreTabWorkspace,
  setRecentsPersistHandler,
  useRecentsStore,
} from "../features/tabs";
import { decodeBinaryTree } from "../features/vault";
import type { BootResult, FlatTreeNode } from "../features/vault";

interface LoaderData {
  boot: BootResult;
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
    const treePromise = loadTreeSeed();
    // Fire the loopback media-server fetch in parallel — off the TTI path.
    // Vault embeds use relative paths resolved by the active root on Rust.
    void ensureMediaServerUrl();
    const boot = await bootPromise;
    const tree = await treePromise;
    ttiMark("boot_resolved");
    // Seed stores BEFORE the first render. Hydrating here makes the first
    // commit final, avoiding a second pass inside the first-paint window.
    initSettings(boot.settings);
    restoreTabWorkspace({ workspace: boot.workspace, vaultPath: boot.vault_path ?? undefined });
    if (boot.workspace?.recentFiles && boot.workspace.recentFiles.length > 0) {
      useRecentsStore.getState().setRecents(boot.workspace.recentFiles);
    }
    setRecentsPersistHandler(() => triggerWorkspaceSave());
    if (boot.vault_path) {
      useRecentsStore.getState().normalizePathsForVault(boot.vault_path);
    }
    initWorkspaceSnapshot(boot.workspace);
    const initialPinned = boot.workspace?.pinnedCommands ?? [];
    useWorkspaceToggleStore.getState().initFromSnapshot({
      pinnedCommands: initialPinned,
    });
    initWorkspacePins(initialPinned, (ids) => {
      useWorkspaceToggleStore.getState().set("pinnedCommands", ids);
    });
    if (shouldPrefetchEditor(boot)) {
      prefetchEditorChunk();
    }
    // `boot.tree` ships empty (slim strips the rows to keep megabytes off
    // the invoke), so hydrate the field here with the loader-decoded seed:
    // one complete BootResult to the first render, `boot.tree` semantics
    // unchanged for everything downstream (useVaultTree seeds from it and
    // skips its post-mount handshake when rows are present).
    return { boot: { ...boot, tree } };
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

  component: function RouteComponent() {
    const { boot } = Route.useLoaderData();
    return <Boot boot={boot} />;
  },
});
