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
import { WindowControls } from "./WindowControls";
import type { BootResult } from "../features/vault";
import { switchVaultOrchestrated } from "../shared/session";
import { useWorkspacePersistence } from "../shared/hooks/workspacePersistence";
import { ttiMark, forceLayoutFlush, writeTtiReport } from "./tti";
import { scheduleDeferredPreloads } from "./deferred";
import { runBootContributions } from "./contributions";
import { WorkspaceLayout } from "./WorkspaceLayout";
import { VaultTransitionOverlay } from "./VaultTransitionOverlay";
import "./registrations";

export interface WorkspaceShellProps {
  boot?: BootResult;
}

export function WorkspaceShell({ boot: propBoot }: WorkspaceShellProps = {}) {
  const loaderData = useLoaderData({ strict: false }) as
    | { boot?: BootResult }
    | undefined;
  const boot = propBoot ?? loaderData?.boot;

  // Debounced save-back of the unified workspace snapshot (tabs, tree, pins, graph).
  useWorkspacePersistence();

  // Every command/benchmark registration happens here exactly once. Barrels are
  // pure, so this manifest is the only place the live set is defined; it runs
  // after first paint to keep registration off the boot critical path.
  useEffect(() => {
    runBootContributions();
  }, []);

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
      <div className="relative flex h-screen w-full flex-col">
        {/* Every platform is frameless, so the first screen needs the chrome
            WorkspaceFrame usually owns: a gutter, drag strip and caption
            buttons. Without them a Windows user cannot move, minimise or close
            the app before a vault is open. macOS keeps its native lights. */}
        <div
          aria-hidden="true"
          className="basalt-drag-region h-[var(--sat-chrome-top-gutter)] w-full shrink-0 bg-[var(--sat-surface-2)]"
        />
        <div
          aria-hidden="true"
          className="basalt-drag-region absolute inset-x-0 top-[var(--sat-chrome-top-gutter)] z-30 h-[var(--sat-chrome-header-height)]"
        />
        <div className="absolute right-0 top-[var(--sat-chrome-top-gutter)] z-40 flex h-[var(--sat-chrome-header-height)] items-center">
          <WindowControls />
        </div>
        <VaultSplash
          isIndexing={isIndexing}
          status={status}
          onOpenVault={pickAndSetVault}
          onCreateVaultSubmit={createNewVault}
          onPickParentPath={pickVaultParent}
          getDefaultParentPath={getDefaultVaultParent}
        />
        <VaultTransitionOverlay />
      </div>
    );
  }

  return (
    <>
      {/* Keyed so a vault switch remounts the whole tree instead of diffing
          one vault's tabs into another's. The curtain sits outside the key so
          it survives that remount. */}
      <WorkspaceLayout
        key={boot.vault_path}
        vaultPath={boot.vault_path}
        initialOpenFolders={boot.workspace?.treeExpandedFolders}
        mutations={mutations}
      />
      <VaultTransitionOverlay />
    </>
  );
}
