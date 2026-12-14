import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "@tanstack/react-router";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining tags component only; the barrel re-exports TagDialogs which pulls ui-popup into the boot graph
import { TagColorStyles } from "../features/tags/components/TagColorStyles";
import { LeafPortalHost, type Workspace, type WorkspaceLeaf } from "../features/workspace";
import { LeafHeader, useGestures } from "../shared";
import {
  createNoteFromQuery,
  openNote,
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import { usePreviewDeps } from "../shared/hooks/usePreviewDeps";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { markInitialMountComplete } from "../shared/actions/appRuntimeRef";
import { createAppRuntime, type AppRuntime } from "./appRuntime";
import { Overlays } from "./Overlays";
import { StatusBar } from "./StatusBar";
import { ttiMark } from "./tti";
import { VaultProfile } from "./VaultProfile";
import { WindowControls } from "./WindowControls";

export interface WorkspaceHostProps {
  vaultPath: string;
  /** Raw persisted workspace payload from the boot result (v3 or v4). */
  bootWorkspace?: unknown;
  initialSettings?: Record<string, unknown>;
}

/**
 * Vault switcher hosted by the left sidedock itself: portalled into
 * `workspace.leftSplit.vaultProfileEl` (`.workspace-sidedock-vault-profile`
 * inside `leftSplit.containerEl`), so it reserves height in the dock and
 * disappears with it when collapsed — no external bottom bar or ribbon spacer.
 */
function LeftDockVaultProfile({ workspace }: { workspace: Workspace }) {
  const [vaultProfileEl, setVaultProfileEl] = useState<HTMLElement | null>(
    () => workspace.leftSplit.vaultProfileEl,
  );
  useEffect(
    () =>
      workspace.subscribe(() =>
        setVaultProfileEl(workspace.leftSplit.vaultProfileEl),
      ),
    [workspace],
  );
  if (!vaultProfileEl) return null;
  return createPortal(<VaultProfile />, vaultProfileEl);
}

/**
 * Live shell host for the imperative workspace (ADR-0139 §2.2): builds the
 * headless `App` + `Workspace` runtime once per vault, hydrates the
 * persisted snapshot before first paint (v3 vaults migrate in
 * `hydrateWorkspaceSnapshot`), mounts the imperative tree into
 * `[data-basalt-workspace-frame]`, and renders every leaf through the one
 * React tree in `LeafPortalHost` — moves reparent DOM only.
 *
 * The runtime is created during render (leaf views need it on first paint)
 * and disposed from an effect cleanup. StrictMode's simulated unmount
 * disposes it and clears the ref; the remount setup recreates it and forces
 * a rerender, so dev double-mount neither leaks the first runtime nor
 * leaves a disposed one attached. Editor-context sync runs once inside
 * `createAppRuntime` — this host does not subscribe a second time.
 */
export function WorkspaceHost({
  vaultPath,
  bootWorkspace,
  initialSettings,
}: WorkspaceHostProps) {
  const router = useRouter();
  const [, forceRemount] = useReducer((n: number) => n + 1, 0);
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

  // Runtime lifecycle: dispose on unmount, recreate on StrictMode remount.
  useLayoutEffect(() => {
    if (runtimeRef.current === null) {
      const created = createAppRuntime({
        vaultPath,
        initialSettings,
        invalidateRoute: () => router.invalidate(),
      });
      if (bootWorkspace !== undefined) created.hydrate(bootWorkspace);
      runtimeRef.current = created;
      forceRemount();
    }
    const active = runtimeRef.current;
    return () => {
      active.dispose();
      if (runtimeRef.current === active) runtimeRef.current = null;
    };
    // Mount-only by design: vault switches remount this host via `key`, and
    // the StrictMode remount path reads the ref rather than this closure.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- mount-only lifecycle; see above
  }, []);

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
    return () => {
      runtime.workspace.containerEl.remove();
    };
  }, [runtime]);

  // Stable per runtime: a fresh callback per host render breaks the
  // memoized `LeafHeader` entries in `LeafPortalHost`.
  const renderLeafHeader = useCallback(
    (leaf: WorkspaceLeaf, headerKey: string) => {
      const descriptor = runtime.app.views.get(leaf.viewType);
      return (
        <LeafHeader
          leaf={leaf}
          workspace={runtime.workspace}
          headerKey={headerKey}
          viewName={descriptor?.name}
          canRename={Boolean(descriptor?.canRename)}
          canToggleMode={Boolean(descriptor?.canToggleMode)}
          renameNote={renameTabNote}
          onRevealFolder={revealFolder}
        />
      );
    },
    [runtime],
  );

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
      <div ref={hostRef} className="horizontal-main-container flex min-h-0 min-w-0 flex-1" />
      <LeftDockVaultProfile workspace={runtime.workspace} />
      <TagColorStyles app={runtime.app} />
      <LeafPortalHost
        workspace={runtime.workspace}
        app={runtime.app}
        renderLeafHeader={renderLeafHeader}
      />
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
      <StatusBar app={runtime.app} />
    </div>
  );
}
