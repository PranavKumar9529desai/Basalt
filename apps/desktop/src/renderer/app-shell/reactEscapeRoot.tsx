import { lazy, Suspense, useCallback, useLayoutEffect } from "react";
import ReactDOM from "react-dom/client";
import type { KeybindingService } from "@workspace/keybindings/pure";
import { KeybindingProvider } from "@workspace/keybindings/react";
import { AppearanceEffects } from "../features/settings";
import { TagColorStyles } from "../features/tags";
import type { WorkspaceLeaf } from "../features/workspace";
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
import type { OverlayHost } from "./overlayHost";
import { Overlays } from "./Overlays";
import { ttiMark } from "./tti";

const CreateVaultDialog = lazy(() =>
  import("../features/vault/components/CreateVaultDialog").then((m) => ({
    default: m.CreateVaultDialog,
  })),
);

export interface EscapeRootSplashActions {
  readonly isIndexing: boolean;
  readonly status: string | null;
  readonly isCreateOpen: boolean;
  onCreateOpenChange(open: boolean): void;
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
      readonly overlayHost?: OverlayHost;
    };

export interface ReactEscapeRoot {
  render(state: EscapeRootState): void;
  dispose(): void;
}

/**
 * Legacy view bridge mounted inside the single host React escape root.
 * Native shell chrome (WindowControls, StatusBar, VaultProfile, VaultSplash,
 * and HUDs) is mounted directly by `BasaltHost` / `OverlayHost`. This bridge
 * serves only allowlisted legacy views, lazy unconverted modals, and
 * quarantined vendor islands until Stage 4 deletes first-party React.
 */
function LegacyViewBridge({
  runtime,
  vaultPath,
  overlayHost,
}: {
  runtime: AppRuntime;
  vaultPath: string;
  overlayHost?: OverlayHost;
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

  return (
    <>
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
        overlayHost={overlayHost}
      />
    </>
  );
}

function EscapeRootShell({ state }: { state: EscapeRootState }) {
  const content = (
    <>
      <AppearanceEffects />
      {state.mode === "splash" && state.splash.isCreateOpen ? (
        <Suspense fallback={null}>
          <CreateVaultDialog
            open={state.splash.isCreateOpen}
            onOpenChange={state.splash.onCreateOpenChange}
            onSubmit={state.splash.onCreateVaultSubmit}
            onPickParent={state.splash.onPickParentPath}
            getDefaultParent={state.splash.getDefaultParentPath}
          />
        </Suspense>
      ) : null}
      {state.mode === "active" ? (
        <LegacyViewBridge
          runtime={state.runtime}
          vaultPath={state.vaultPath}
          overlayHost={state.overlayHost}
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
 * unconverted lazy modals inside `Overlays` / `CreateVaultDialog`, and
 * quarantined vendor islands until Stage 4 deletes first-party React.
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
