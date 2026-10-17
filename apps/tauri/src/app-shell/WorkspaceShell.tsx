/**
 * WorkspaceShell — Unified Entry Layout Shell (ADR-077).
 *
 * Collapses the historical 5-layer trampoline (Boot -> Shell -> Workspace) into
 * a single declarative workspace layout component. Consumes boot data directly
 * from the streaming route loader, manages workspace persistence and TTI frame
 * instrumentation, and mounts the application context provider.
 */

import { useEffect } from "react";
import { useLoaderData } from "@tanstack/react-router";
import { useVaultMutations, VaultSplash } from "../features/vault";
import type { BootResult, FlatTreeNode } from "../features/vault";
import { VaultTransitionOverlay } from "@workspace/ui/components/vault-transition";
import { AppProvider, pickAndSwitchVault, useVaultTransitionStore } from "../shared";
import { useWorkspacePersistence } from "../shared/workspacePersistence";
import { ttiMark, forceLayoutFlush, writeTtiReport } from "./tti";
import { scheduleDeferredPreloads } from "./deferred";
import { WorkspaceLayout } from "./WorkspaceLayout";
import "./registrations";

export interface WorkspaceShellProps {
  boot?: BootResult;
}
const EMPTY_TREE: FlatTreeNode[] = [];


export function WorkspaceShell({ boot: propBoot }: WorkspaceShellProps = {}) {
  const loaderData = useLoaderData({ strict: false }) as
    | { boot?: BootResult }
    | undefined;
  const boot = propBoot ?? loaderData?.boot;

  // Debounced save-back of the unified workspace snapshot (tabs, tree, pins, graph).
  useWorkspacePersistence();

  // TTI instrumentation & frame profiling
  useEffect(() => {
    if (!boot) return;

    ttiMark("mount_effect");
    ttiMark("show_resolved");

    let probe1 = 0;
    let probe2 = 0;
    probe1 = window.setTimeout(() => {
      ttiMark("frame1_task0");
      probe2 = window.setTimeout(() => ttiMark("frame1_task1"), 0);
    }, 0);

    const rafIds: number[] = [];
    let frame = 0;
    const step = () => {
      ttiMark(`raf_frame${frame + 1}`);
      if (frame === 0) {
        ttiMark("frame1_start");
        forceLayoutFlush();
        ttiMark("frame1_layout");
        ttiMark("workspace_painted");

        // Declarative preloading for deferred commands and modal overlays (ADR-077)
        scheduleDeferredPreloads();
      }
      frame += 1;
      if (frame < 5) rafIds.push(requestAnimationFrame(step));
      else if (frame === 5) {
        void writeTtiReport({
          status: boot.status,
          note_count: boot.note_count,
          timings: boot.timings,
        });
      }
    };
    rafIds.push(requestAnimationFrame(step));

    return () => {
      window.clearTimeout(probe1);
      window.clearTimeout(probe2);
      for (const id of rafIds) cancelAnimationFrame(id);
    };
  }, [boot]);

  const isSwitchingVault = useVaultTransitionStore((s) => s.isSwitching);
  const switchingVaultName = useVaultTransitionStore((s) => s.vaultName);

  const mutations = useVaultMutations();
  const {
    isIndexing,
    status,
    createNewVault,
    getDefaultVaultParent,
    pickVaultParent,
  } = mutations;

  if (!boot || !boot.vault_path) {
    return (
      <>
        <VaultSplash
          isIndexing={isIndexing}
          status={status}
          onOpenVault={pickAndSwitchVault}
          onCreateVaultSubmit={createNewVault}
          onPickParentPath={pickVaultParent}
          getDefaultParentPath={getDefaultVaultParent}
        />
        <VaultTransitionOverlay
          isOpen={isSwitchingVault}
          vaultName={switchingVaultName}
        />
      </>
    );
  }

  return (
    <>
      <AppProvider
        key={boot.vault_path}
        vaultPath={boot.vault_path}
        initialTree={boot.tree ?? EMPTY_TREE}
        initialOpenFolders={boot.workspace?.treeExpandedFolders}
        mutations={mutations}
      >
        <WorkspaceLayout />
      </AppProvider>
      <VaultTransitionOverlay
        isOpen={isSwitchingVault}
        vaultName={switchingVaultName}
      />
    </>
  );
}
