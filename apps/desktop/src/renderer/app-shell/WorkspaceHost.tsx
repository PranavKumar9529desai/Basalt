import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "@tanstack/react-router";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining tags component only; the barrel re-exports TagDialogs which pulls ui-popup into the boot graph
import { TagColorStyles } from "../features/tags/components/TagColorStyles";
import type { Workspace, WorkspaceLeaf } from "../features/workspace";
import { LeafPortalHost } from "./LeafPortalHost";
import { LeafHeader, useGestures } from "../shared";
import {
  createNoteFromQuery,
  openNote,
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import { usePreviewDeps } from "../shared/hooks/usePreviewDeps";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { getOrCreateBootTransport } from "../shared/session/bootTransport";
import {
  clearAppRuntime,
  markInitialMountComplete,
  setAppRuntime,
} from "../shared/actions/appRuntimeRef";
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
function LeftDockVaultProfile({
  workspace,
  events,
}: {
  workspace: Workspace;
  events: AppRuntime["app"]["events"];
}) {
  const [vaultProfileEl, setVaultProfileEl] = useState<HTMLElement | null>(
    () => workspace.leftSplit.vaultProfileEl,
  );
  useEffect(
    () =>
      events.on("workspace:layout-changed", () => {
        setVaultProfileEl(workspace.leftSplit.vaultProfileEl);
      }),
    [workspace, events],
  );
  if (!vaultProfileEl) return null;
  return createPortal(<VaultProfile />, vaultProfileEl);
}

/**
 * Runtime whose disposal was deferred past a possible StrictMode simulated
 * remount (see the creation effect below). A following host (vault switch)
 * disposes it synchronously before creating its own runtime, preserving
 * the hand-over order of the singleton installs inside `createAppRuntime`.
 */
let pendingDisposeRuntime: AppRuntime | null = null;

/** Dispose the runtime a prior keyed host deferred past a StrictMode remount. */
function disposePendingRuntime(): void {
  const stale = pendingDisposeRuntime;
  pendingDisposeRuntime = null;
  stale?.dispose();
}

/** Leaf/overlay tree that needs the live runtime; mounted only once it exists. */
function WorkspaceHostInner({
  runtime,
  vaultPath,
}: {
  runtime: AppRuntime;
  vaultPath: string;
}) {
  const previewDeps = usePreviewDeps(runtime.viewServices);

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

  return (
    <>
      <LeftDockVaultProfile
        workspace={runtime.workspace}
        events={runtime.app.events}
      />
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
    </>
  );
}

/**
 * Live shell host for the imperative workspace (ADR-0139 §2.2): builds the
 * headless `App` + `Workspace` runtime once per vault, hydrates the
 * persisted snapshot before first paint (v3 vaults migrate in
 * `hydrateWorkspaceSnapshot`), mounts the imperative tree into
 * `[data-basalt-workspace-frame]`, and renders every leaf through the one
 * React tree in `LeafPortalHost` — moves reparent DOM only.
 *
 * The runtime is created in a layout effect declared before the attach
 * effect, outside render, so creation has one site and lands
 * connected, before paint. Boot stage state is pulled synchronously at
 * creation from the loader's already-awaited boot result (this host only
 * mounts for a loaded vault): `vault.bootReady` is true the moment the
 * hub exists, with no reliance on the once-only `vault:stage` event
 * reaching this late subscriber. Disposal defers to a microtask that a
 * StrictMode remount cancels (token bump), so dev double-mount reuses the
 * single runtime instead of initializing twice; a real unmount still
 * deregisters synchronously and disposes in that microtask. Editor-context
 * sync runs once inside `createAppRuntime` — this host does not subscribe
 * a second time.
 */
export function WorkspaceHost({
  vaultPath,
  bootWorkspace,
  initialSettings,
}: WorkspaceHostProps) {
  const router = useRouter();
  const runtimeRef = useRef<AppRuntime | null>(null);
  const disposeTokenRef = useRef(0);
  const [runtime, setRuntime] = useState<AppRuntime | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useGestures();

  // Runtime lifecycle (mount-only): create once in a layout effect, before
  // the attach effect below runs. Vault switches remount this host via
  // `key`, so props are read from the mount closure.
  useLayoutEffect(() => {
    // A setup (including a StrictMode remount) cancels any pending dispose.
    disposeTokenRef.current += 1;
    if (runtimeRef.current === null) {
      if (pendingDisposeRuntime !== null) {
        disposePendingRuntime();
      }
      const created = createAppRuntime({
        directTransport: getOrCreateBootTransport(),
        vaultPath,
        initialSettings,
        invalidateRoute: () => router.invalidate(),
      });
      if (bootWorkspace !== undefined) created.hydrate(bootWorkspace);
      // Boot stage pulled synchronously (ADR-0140 decision 47): the loader
      // awaited the Rust `boot` query, which only resolves at Ready, and
      // this host mounts only for a loaded vault — so readiness is known
      // now, not whenever (if ever) `vault:stage` reaches this subscriber.
      created.app.vault.setSessionInfo({ vaultPath, bootReady: true });
      runtimeRef.current = created;
    } else {
      if (pendingDisposeRuntime === runtimeRef.current) {
        pendingDisposeRuntime = null;
      }
      setAppRuntime(runtimeRef.current);
    }
    setRuntime(runtimeRef.current);

    const active = runtimeRef.current;
    const token = disposeTokenRef.current;
    return () => {
      clearAppRuntime(active);
      pendingDisposeRuntime = active;
      queueMicrotask(() => {
        if (disposeTokenRef.current !== token) return;
        if (pendingDisposeRuntime === active) pendingDisposeRuntime = null;
        if (runtimeRef.current === active) runtimeRef.current = null;
        active.dispose();
      });
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- mount-only lifecycle; see above
  }, []);

  useLayoutEffect(() => {
    ttiMark("shell_committed");
    markInitialMountComplete();
  }, []);

  // Layout effect: attach before passive effects create views, so leaf
  // content (CodeMirror measurement) mounts into a connected tree.
  useLayoutEffect(() => {
    if (!runtime) return;
    const host = hostRef.current;
    if (!host) return;
    runtime.workspace.attachTo(host);
    return () => {
      runtime.workspace.containerEl.remove();
    };
  }, [runtime]);

  useEffect(() => {
    if (!runtime) return;
    if (bootWorkspace !== undefined || runtime.workspace.layoutReady) return;
    let cancelled = false;
    void runtime.app.directTransport
      .send("get_workspace_snapshot")
      .then((outcome) => {
        if (!outcome.ok) throw new Error(outcome.error.message);
        return outcome.value;
      })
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
      {runtime ? (
        <WorkspaceHostInner runtime={runtime} vaultPath={vaultPath} />
      ) : null}
    </div>
  );
}
