import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import ReactDOM from "react-dom/client";
import type { KeybindingService } from "@workspace/keybindings/pure";
import { KeybindingProvider } from "@workspace/keybindings/react";
import { AppearanceEffects } from "../features/settings";
import { TagColorStyles } from "../features/tags";
import type { Workspace, WorkspaceLeaf } from "../features/workspace";
import { LeafHeader, useGestures } from "../shared";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { usePreviewDeps } from "../shared/hooks/usePreviewDeps";
import {
  createNoteFromQuery,
  openNote,
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import type { AppRuntime } from "./appRuntime";
import { LeafPortalHost } from "./LeafPortalHost";
import { isAllowlistedLegacyView } from "./legacyViewBridge";
import { Overlays } from "./Overlays";
import { StatusBar } from "./StatusBar";
import { ttiMark } from "./tti";
import { VaultProfile } from "./VaultProfile";
import { WindowControls } from "./WindowControls";

const VaultSplash = lazy(() =>
  import("../features/vault/components/VaultSplash").then((m) => ({
    default: m.VaultSplash,
  })),
);

export interface EscapeRootSplashActions {
  readonly isIndexing: boolean;
  readonly status: string | null;
  onOpenVault(): Promise<void>;
  onCreateVaultSubmit(parentPath: string, name: string): Promise<boolean>;
  onPickParentPath(): Promise<string | null>;
  getDefaultParentPath(): Promise<string | null>;
}

export type EscapeRootState =
  | { readonly mode: "hidden" }
  | {
      readonly mode: "splash";
      readonly keymap: KeybindingService;
      readonly splash: EscapeRootSplashActions;
    }
  | {
      readonly mode: "active";
      readonly keymap: KeybindingService;
      readonly runtime: AppRuntime;
      readonly vaultPath: string;
      readonly workspaceHostEl: HTMLElement;
    };

export interface ReactEscapeRoot {
  render(state: EscapeRootState): void;
  dispose(): void;
}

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
 * Legacy view bridge mounted inside the single host React escape root.
 * Enforces the explicit allowlist from `legacyViewBridge.ts` and delegates
 * stable per-leaf portalling to `LeafPortalHost` without owning state.
 */
function LegacyViewBridge({
  runtime,
  vaultPath,
  workspaceHostEl,
}: {
  runtime: AppRuntime;
  vaultPath: string;
  workspaceHostEl: HTMLElement;
}) {
  useGestures();
  const previewDeps = usePreviewDeps(runtime.viewServices);

  useLayoutEffect(() => {
    ttiMark("shell_committed");
  }, [runtime]);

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

  const renderLeaf = useCallback(
    (leaf: WorkspaceLeaf) => {
      const descriptor = runtime.app.views.get(leaf.viewType);
      if (!isAllowlistedLegacyView(leaf.viewType, descriptor)) {
        return (
          <div className="workspace-view-unavailable sat-type-compact">
            Legacy view not allowlisted: {leaf.viewType}
          </div>
        );
      }
      const Component = descriptor?.component as
        | React.ComponentType<{
            leaf: WorkspaceLeaf;
            app: AppRuntime["app"];
            leafId: string;
            paneId: string;
            pane: WorkspaceLeaf["parent"];
          }>
        | undefined;
      if (!Component) {
        return (
          <div className="workspace-view-unavailable sat-type-compact">
            View unavailable: {leaf.viewType}
          </div>
        );
      }
      return (
        <Component
          leaf={leaf}
          app={runtime.app}
          leafId={leaf.id}
          paneId={leaf.parent?.id ?? ""}
          pane={leaf.parent}
        />
      );
    },
    [runtime],
  );

  const captionSlot = workspaceHostEl.querySelector(
    "[data-basalt-caption-slot]",
  );

  return (
    <>
      {captionSlot ? createPortal(<WindowControls />, captionSlot) : null}
      <LeftDockVaultProfile
        workspace={runtime.workspace}
        events={runtime.app.events}
      />
      <TagColorStyles app={runtime.app} />
      <LeafPortalHost
        workspace={runtime.workspace}
        app={runtime.app}
        renderLeaf={renderLeaf}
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
        clipboard={runtime.clipboard}
      />
      <StatusBar app={runtime.app} />
    </>
  );
}

function EscapeRootShell({ state }: { state: EscapeRootState }) {
  const content = (
    <>
      <AppearanceEffects />
      {state.mode === "splash" ? (
        <div className="relative flex h-screen w-full flex-col">
          <div
            aria-hidden="true"
            className="basalt-drag-region absolute inset-x-0 top-0 z-30 h-[var(--sat-chrome-header-height)]"
          />
          <div className="absolute right-0 top-0 z-40 flex h-[var(--sat-chrome-header-height)] items-center">
            <WindowControls />
          </div>
          <Suspense fallback={null}>
            <VaultSplash
              isIndexing={state.splash.isIndexing}
              status={state.splash.status}
              onOpenVault={() => {
                void state.splash.onOpenVault();
              }}
              onCreateVaultSubmit={state.splash.onCreateVaultSubmit}
              onPickParentPath={state.splash.onPickParentPath}
              getDefaultParentPath={state.splash.getDefaultParentPath}
            />
          </Suspense>
        </div>
      ) : null}
      {state.mode === "active" ? (
        <LegacyViewBridge
          runtime={state.runtime}
          vaultPath={state.vaultPath}
          workspaceHostEl={state.workspaceHostEl}
        />
      ) : null}
    </>
  );
  if (state.mode === "hidden") return content;
  return <KeybindingProvider service={state.keymap}>{content}</KeybindingProvider>;
}

/**
 * Create the single host-owned React escape root (ADR-0149 / ADR-0151).
 *
 * Loaded lazily by `BasaltHost` so `main.ts` and the host state machine stay
 * free of static React imports. Serves only the temporary `LegacyViewBridge`,
 * legacy modals inside `Overlays`, `VaultSplash`, and quarantined vendor
 * islands until Stage 4 deletes first-party React.
 */
export function createReactEscapeRoot(containerEl: HTMLElement): ReactEscapeRoot {
  const root = ReactDOM.createRoot(containerEl, {
    onCaughtError: (err, info) => {
      console.error("[React:caught]", err, info.componentStack);
    },
    onUncaughtError: (err, info) => {
      console.error("[React:uncaught]", err, info.componentStack);
    },
  });
  let disposed = false;

  return {
    render(state: EscapeRootState): void {
      if (disposed) return;
      root.render(<EscapeRootShell state={state} />);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.unmount();
    },
  };
}
