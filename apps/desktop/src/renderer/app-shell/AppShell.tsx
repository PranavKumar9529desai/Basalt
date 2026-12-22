/**
 * AppShell — Unified Entry Layout Shell (ADR-077 / ADR-0126).
 *
 * Consumes boot data from the route loader, manages TTI frame
 * instrumentation and deferred preloads, and mounts either VaultSplash
 * or the keyed `<WorkspaceHost />` (App hub + imperative workspace).
 */

import { useCallback, useEffect } from "react";
import { useLoaderData, useRouter } from "@tanstack/react-router";
import { VaultSplash, type BootResult } from "../features/vault";
import { useVaultSessionActions } from "../shared/session";
import { runBootContributions } from "./contributions";
import { scheduleDeferredPreloads } from "./deferred";
import { forceLayoutFlush, ttiMark, writeTtiReport } from "./tti";
import { VaultTransitionOverlay } from "./VaultTransitionOverlay";
import { WindowControls } from "./WindowControls";
import { WorkspaceHost } from "./WorkspaceHost";

export interface AppShellProps {
  boot?: BootResult;
}

function VaultSplashView() {
  const router = useRouter();
  // No WorkspaceHost is mounted on the splash, so there is no runtime to read
  // `invalidateRoute` from — pass the router invalidator explicitly. Session
  // actions use boot/session endpoints and work without the per-vault
  // ViewServices installed inside WorkspaceHost.
  const invalidateRoute = useCallback(() => router.invalidate(), [router]);
  const {
    isIndexing,
    status,
    pickAndSetVault,
    createNewVault,
    getDefaultVaultParent,
    pickVaultParent,
  } = useVaultSessionActions({ invalidateRoute });

  return (
    <div className="relative flex h-screen w-full flex-col">
      <div
        aria-hidden="true"
        className="basalt-drag-region absolute inset-x-0 top-0 z-30 h-[var(--sat-chrome-header-height)]"
      />
      <div className="absolute right-0 top-0 z-40 flex h-[var(--sat-chrome-header-height)] items-center">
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

export function AppShell({ boot: propBoot }: AppShellProps = {}) {
  const loaderData = useLoaderData({ strict: false }) as
    | { boot?: BootResult }
    | undefined;
  const boot = propBoot ?? loaderData?.boot;

  useEffect(() => {
    runBootContributions();
  }, []);

  useEffect(() => {
    if (!boot) return;

    ttiMark("mount_effect");
    ttiMark("show_resolved");

    // Layout is synchronous app work. Flushing it here prices it on its own,
    // without waiting for a compositor frame; the rAF below then measures
    // presentation only, so a window that gets no frames reads as a wait
    // instead of inflating "first painted frame".
    forceLayoutFlush();
    ttiMark("layout_done");
    ttiMark(
      document.visibilityState === "visible" ? "doc_visible" : "doc_hidden",
    );
    ttiMark(document.hasFocus() ? "doc_focused" : "doc_unfocused");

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
        ttiMark("workspace_painted");

        scheduleDeferredPreloads();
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

  if (!boot || !boot.vault_path) {
    return <VaultSplashView />;
  }

  return (
    <>
      <WorkspaceHost
        key={boot.vault_path}
        vaultPath={boot.vault_path}
        bootWorkspace={boot.workspace}
        initialSettings={{ ...boot.settings, ...boot.vault_settings }}
      />
      <VaultTransitionOverlay />
    </>
  );
}
