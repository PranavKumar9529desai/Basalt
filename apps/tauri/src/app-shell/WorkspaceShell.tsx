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
import { AppProvider } from "../shared";
import { switchVaultOrchestrated } from "../shared/session";
import { useWorkspacePersistence } from "../shared/workspacePersistence";
import { ttiMark, forceLayoutFlush, writeTtiReport } from "./tti";
import { scheduleDeferredPreloads } from "./deferred";
import { WorkspaceLayout } from "./WorkspaceLayout";
import { VaultTransitionOverlay } from "./VaultTransitionOverlay";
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

  const mutations = useVaultMutations({ onSwitchVault: switchVaultOrchestrated });
  const {
    isIndexing,
    status,
    pickAndSetVault,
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
          onOpenVault={pickAndSetVault}
          onCreateVaultSubmit={createNewVault}
          onPickParentPath={pickVaultParent}
          getDefaultParentPath={getDefaultVaultParent}
        />
        <VaultTransitionOverlay />
      </>
    );
  }

  return (
    <>
      {/* Outside the keyed AppProvider: invalidating the route swaps the provider
          (and every descendant) mid-switch, which would unmount the curtain
          before hydration finishes. */}
      <AppProvider
        key={boot.vault_path}
        vaultPath={boot.vault_path}
        initialTree={boot.tree ?? EMPTY_TREE}
        initialOpenFolders={boot.workspace?.treeExpandedFolders}
        mutations={mutations}
      >
        <WorkspaceLayout />
      </AppProvider>
      <VaultTransitionOverlay />
    </>
  );
}
