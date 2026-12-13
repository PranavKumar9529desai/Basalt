import { useEffect, useLayoutEffect, useRef } from "react";
import { useRouter } from "@tanstack/react-router";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining tags component only; the barrel re-exports TagDialogs which pulls ui-popup into the boot graph
import { TagColorStyles } from "../features/tags/components/TagColorStyles";
import { LeafPortalHost } from "../features/workspace";
import { useGestures } from "../shared";
import { refreshEditorContext } from "../shared/actions/activeEditor";
import {
  createNoteFromQuery,
  openNote,
} from "../shared/actions/workspaceActions";
import { usePreviewDeps } from "../shared/hooks/usePreviewDeps";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { markInitialMountComplete } from "../shared/actions/appRuntimeRef";
import { createAppRuntime, type AppRuntime } from "./appRuntime";
import { Overlays } from "./Overlays";
import { StatusBar } from "./StatusBar";
import { ttiMark } from "./tti";
import { WindowControls } from "./WindowControls";
import "./workspaceHost.css";

export interface WorkspaceHostProps {
  vaultPath: string;
  /** Raw persisted workspace payload from the boot result (v3 or v4). */
  bootWorkspace?: unknown;
  initialSettings?: Record<string, unknown>;
}

/**
 * Live shell host for the imperative workspace (ADR-0139 §2.2): builds the
 * headless `App` + `Workspace` runtime once per vault, hydrates the
 * persisted snapshot before first paint (v3 vaults migrate in
 * `hydrateWorkspaceSnapshot`), mounts the imperative tree into
 * `[data-basalt-workspace-frame]`, and renders every leaf through the one
 * React tree in `LeafPortalHost` — moves reparent DOM only.
 */
export function WorkspaceHost({
  vaultPath,
  bootWorkspace,
  initialSettings,
}: WorkspaceHostProps) {
  const router = useRouter();
  const runtimeRef = useRef<AppRuntime | null>(null);
  if (runtimeRef.current === null) {
    const runtime = createAppRuntime({
      vaultPath,
      initialSettings,
      invalidateRoute: () => router.invalidate(),
    });
    if (bootWorkspace !== undefined) runtime.hydrate(bootWorkspace);
    runtimeRef.current = runtime;
  }
  const runtime = runtimeRef.current;

  useGestures();
  const previewDeps = usePreviewDeps(runtime.viewServices);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    ttiMark("shell_committed");
    markInitialMountComplete();
  }, []);

  // Layout effect: attach before passive effects create views, so leaf
  // content (CodeMirror measurement) mounts into a connected tree.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    runtime.workspace.attachTo(host);
    refreshEditorContext();
    const unsubscribe = runtime.workspace.subscribe(() =>
      refreshEditorContext(),
    );
    return () => {
      unsubscribe();
      runtime.workspace.containerEl.remove();
    };
  }, [runtime]);

  useEffect(() => {
    if (bootWorkspace !== undefined || runtime.workspace.layoutReady) return;
    let cancelled = false;
    void runtime.app.transport
      .query("get_workspace_snapshot")
      .then((raw) => {
        if (!cancelled) runtime.hydrate(raw);
      })
      .catch(() => {
        if (!cancelled) runtime.hydrate(null);
      });
    return () => {
      cancelled = true;
    };
  }, [runtime, bootWorkspace]);

  return (
    <div
      data-basalt-workspace-frame=""
      className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]"
    >
      <div className="pointer-events-none absolute right-0 top-0 z-40 flex h-[var(--sat-chrome-header-height)] items-center">
        <div
          aria-hidden="true"
          data-caption-inset=""
          className="h-full w-[var(--sat-chrome-caption-gutter)] shrink-0"
        />
        <div className="pointer-events-auto flex h-full items-center">
          <WindowControls />
        </div>
      </div>
      <div ref={hostRef} className="flex min-h-0 min-w-0 flex-1" />
      <TagColorStyles app={runtime.app} />
      <LeafPortalHost workspace={runtime.workspace} app={runtime.app} />
      <Overlays
        onSearchOpen={openNote}
        onCreateNote={createNoteFromQuery}
        previewDeps={previewDeps}
        taskModal={{
          getActivePath: () => getActiveNote()?.path ?? null,
        }}
        vaultPath={vaultPath}
        app={runtime.app}
      />
      <StatusBar />
    </div>
  );
}
