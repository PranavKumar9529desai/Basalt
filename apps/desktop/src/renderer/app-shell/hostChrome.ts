/**
 * Imperative shell chrome controller owned by `BasaltHost` (ADR-0149 /
 * ADR-0151). Mounts native WindowControls, StatusBar, VaultProfile, and
 * VaultSplash directly onto host DOM slots with zero React runtime imports.
 */
import type { CommandService } from "@workspace/commands/pure";
import type { EndpointTables } from "@workspace/platform";
import type { ThemeId } from "@workspace/theme/manifest";
import type { VaultRegistryEntry } from "../features/vault/types";
import type { AppRuntime } from "./appRuntime";
import { createSplashFrameElements, type SplashFrameElements } from "./hostDom";
import type { OverlayHost } from "./overlayHost";
import {
  mountIndexingProgressHud,
  mountRecoveryToastHud,
  mountZoomIndicatorHud,
  type ZoomIndicatorSource,
} from "./hudChrome";
import {
  mountUpdateIndicator,
  type UpdateIndicatorHandle,
} from "./updateIndicator";
import type { UpdateController } from "./updateController";
import {
  mountNativeVaultSplash,
  type NativeVaultSplashOptions,
  type SplashUpdatePayload,
  type VaultSplashHandle,
} from "./splashView";
import {
  mountStatusBar,
  type StatusBarHandle,
  type StatusBarSources,
} from "./statusBarController";
import { mountVaultProfile, type VaultProfileHandle } from "./vaultProfileController";
import {
  mountAppWindowControls,
  type AppWindowControlsHandle,
} from "./windowControlsController";

export {
  mountNativeVaultSplash,
  type NativeVaultSplashOptions,
  type SplashUpdatePayload,
  type VaultSplashHandle,
};

export interface HostChromeController {
  mountActive(params: {
    runtime: AppRuntime;
    frameEl: HTMLDivElement;
    captionSlot: HTMLDivElement;
    commands: CommandService;
    endpoints: EndpointTables;
    overlayHost: OverlayHost;
    updates: UpdateController;
    onSwitchVault: (path: string) => Promise<boolean>;
    onOpenRecovered: (path: string) => void;
    statusBarSources?: StatusBarSources;
    zoomSource?: ZoomIndicatorSource;
  }): void;
  disposeActive(overlayHost: OverlayHost): void;
  mountSplash(params: {
    rootEl: HTMLElement;
    isIndexing: boolean;
    status: string | null;
    recentVaults?: readonly VaultRegistryEntry[];
    importObsidian?: boolean;
    committedThemeId?: ThemeId;
    onOpenVault: () => void;
    onCreateVault: () => void;
    onOpenRecentVault?: (path: string) => void;
    onRemoveRecentVault?: (id: string) => void;
    onDropVaultPath?: (path: string) => void;
    onDropError?: (message: string) => void;
    onImportObsidianChange?: (enabled: boolean) => void;
    onCommitTheme?: (themeId: ThemeId) => void;
    onPreviewTheme?: (themeId: ThemeId) => void;
  }): void;
  updateSplash(next: SplashUpdatePayload): void;
  disposeSplash(): void;
}

export function createHostChromeController(): HostChromeController {
  let windowControls: AppWindowControlsHandle | null = null;
  let statusBar: StatusBarHandle | null = null;
  let vaultProfile: VaultProfileHandle | null = null;
  let vaultProfileHostEl: HTMLElement | null = null;
  let stopVaultProfileSync: (() => void) | null = null;
  let updateIndicator: UpdateIndicatorHandle | null = null;

  let splashFrame: SplashFrameElements | null = null;
  let splashControls: AppWindowControlsHandle | null = null;
  let splashView: VaultSplashHandle | null = null;

  const disposeActive = (overlayHost: OverlayHost) => {
    overlayHost.disconnectVaultHuds();
    stopVaultProfileSync?.();
    stopVaultProfileSync = null;
    updateIndicator?.destroy();
    updateIndicator = null;
    vaultProfile?.destroy();
    vaultProfile = null;
    vaultProfileHostEl = null;
    statusBar?.destroy();
    statusBar = null;
    windowControls?.destroy();
    windowControls = null;
  };

  const disposeSplash = () => {
    splashView?.destroy();
    splashView = null;
    splashControls?.destroy();
    splashControls = null;
    splashFrame?.frameEl.remove();
    splashFrame = null;
  };

  return {
    mountActive(params) {
      disposeActive(params.overlayHost);

      const controls = mountAppWindowControls();
      windowControls = controls;
      if (controls.element) params.captionSlot.appendChild(controls.element);

      const bar = mountStatusBar({
        app: params.runtime.app,
        commands: params.commands,
        ...params.statusBarSources,
      });
      statusBar = bar;
      params.frameEl.appendChild(bar.element);

      const indicator = mountUpdateIndicator({
        controller: params.updates,
        endpoints: params.endpoints,
      });
      updateIndicator = indicator;
      params.runtime.workspace.leftRibbon.updateSlotEl.appendChild(
        indicator.element,
      );

      const syncVaultProfile = () => {
        const targetEl = params.runtime.workspace.leftSplit.vaultProfileEl;
        if (!targetEl || !params.runtime.vaultPath) {
          vaultProfile?.destroy();
          vaultProfile = null;
          vaultProfileHostEl = null;
          return;
        }
        if (vaultProfile && vaultProfileHostEl === targetEl) {
          vaultProfile.update({ vaultPath: params.runtime.vaultPath });
          return;
        }
        vaultProfile?.destroy();
        const handle = mountVaultProfile({
          vaultPath: params.runtime.vaultPath,
          commands: params.commands,
          endpoints: params.endpoints,
          onSwitchVault: params.onSwitchVault,
        });
        vaultProfile = handle;
        vaultProfileHostEl = targetEl;
        targetEl.appendChild(handle.element);
      };
      syncVaultProfile();
      stopVaultProfileSync = params.runtime.app.events.on(
        "workspace:layout-changed",
        syncVaultProfile,
      );

      params.overlayHost.connectVaultHuds({
        vault: params.runtime.app.vault,
        onOpenRecovered: params.onOpenRecovered,
        zoomSource: params.zoomSource,
        createHuds: (container) => [
          mountIndexingProgressHud({ container, vault: params.runtime.app.vault }),
          mountZoomIndicatorHud({ container, source: params.zoomSource }),
          mountRecoveryToastHud({
            container,
            notices: params.overlayHost.notices,
            onOpen: params.onOpenRecovered,
          }),
        ],
      });
    },
    disposeActive,
    mountSplash(params) {
      if (splashFrame) {
        splashView?.update({
          isIndexing: params.isIndexing,
          status: params.status,
          recentVaults: params.recentVaults,
          importObsidian: params.importObsidian,
          committedThemeId: params.committedThemeId,
        });
        return;
      }
      const frame = createSplashFrameElements();
      const controls = mountAppWindowControls();
      if (controls.element) frame.captionSlot.appendChild(controls.element);
      const view = mountNativeVaultSplash({
        isIndexing: params.isIndexing,
        status: params.status,
        recentVaults: params.recentVaults,
        importObsidian: params.importObsidian,
        committedThemeId: params.committedThemeId,
        onOpenVault: params.onOpenVault,
        onCreateVault: params.onCreateVault,
        onOpenRecentVault: params.onOpenRecentVault,
        onRemoveRecentVault: params.onRemoveRecentVault,
        onDropVaultPath: params.onDropVaultPath,
        onDropError: params.onDropError,
        onImportObsidianChange: params.onImportObsidianChange,
        onCommitTheme: params.onCommitTheme,
        onPreviewTheme: params.onPreviewTheme,
      });
      frame.bodyEl.appendChild(view.element);
      params.rootEl.appendChild(frame.frameEl);
      splashFrame = frame;
      splashControls = controls;
      splashView = view;
    },
    updateSplash(next) {
      splashView?.update(next);
    },
    disposeSplash,
  };
}
