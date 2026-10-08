import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { invoke } from "@tauri-apps/api/core";
import { ensureMediaServerUrl } from "../shared";
import { ttiMark } from "../app-shell/tti";
import { Boot, prefetchEditorChunk, shouldPrefetchEditor } from "../app-shell";
import { initSettings } from "../features/settings";
import { restoreTabWorkspace } from "../features/tabs";
import type { BootResult } from "../features/vault";

interface LoaderData {
  boot: BootResult;
}

export const Route = createFileRoute("/")({
  loader: async (): Promise<LoaderData> => {
    ttiMark("loader_start");
    const bootPromise = invoke<BootResult>("boot");
    // Fire the loopback media-server fetch in parallel — off the TTI path.
    // Linux embeds need the URL before first paint; other platforms no-op.
    void ensureMediaServerUrl();
    const boot = await bootPromise;
    ttiMark("boot_resolved");
    // Seed stores BEFORE the first render: both hydrations ran in post-commit
    // effects (Boot's useLayoutEffect / useTabPersistence's useEffect), which
    // forced a second full render inside the Shell-committed → first-paint
    // window of the TTI tail. Hydrating here makes the first commit final.
    initSettings(boot.settings);
    restoreTabWorkspace({ workspace: boot.workspace });
    if (shouldPrefetchEditor(boot)) {
      prefetchEditorChunk();
    }
    return { boot };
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
