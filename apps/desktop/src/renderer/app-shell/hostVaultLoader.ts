/**
 * Lazily imported vault-activation bundle for `BasaltHost` (ADR-0149 / ADR-0150).
 * Keeps native views, feature stores, editor controllers, and command
 * contributions out of the eager `main.ts` -> `BasaltHost` static closure.
 */
import {
  EDITOR_FONT_SIZE_BOUNDS,
  ZOOM_BOUNDS,
} from "../features/settings/runtime";
import { openNote } from "../shared/actions/workspaceActions";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import type { VaultPresentation } from "../shared/app/vaultPresentation";
import type { HostPresentation } from "../shared/app/hostPresentation";
import { createAppRuntime, type AppRuntime } from "./appRuntime";
import { runBootContributions } from "./contributions";
import { createHostChromeController } from "./hostChrome";
import { applyBootHostState, startHostTreeSeed } from "./hostHelpers";
import type { ZoomIndicatorSource } from "./hudChrome";
import type { OverlayHost } from "./overlayHost";
import type { StatusBarSources } from "./statusBarController";

export {
  applyBootHostState,
  createAppRuntime,
  createHostChromeController,
  openNote,
  runBootContributions,
  startHostTreeSeed,
};

export function resetVaultTreeStore(presentation?: VaultPresentation | null): void {
  presentation?.vaultTree.store.getState().resetTree();
}

export function notifyEditorStatus(
  message: string | null,
  runtime?: AppRuntime | null,
): void {
  const controllers = runtime?.app.editorControllers as
    | { notifyStatus?: (message: string | null) => void }
    | undefined;
  controllers?.notifyStatus?.(message);
}

export function registerVaultOverlayReset(
  overlayHost: OverlayHost,
  getVaultPresentation: () => VaultPresentation | null,
): () => void {
  return overlayHost.registerResetHandler(() => {
    getVaultPresentation()?.vaultModal.getState().reset();
  });
}

export function createNativeStatusBarSources(
  hostPresentation: HostPresentation,
  getVaultPresentation: () => VaultPresentation | null,
): StatusBarSources {
  const readEditorStatus = () => getVaultPresentation()?.editorStatus.getState();
  return {
    readStats: () => {
      const state = readEditorStatus();
      return state?.selectionStats ?? state?.docStats ?? null;
    },
    subscribeStats: (listener) => {
      const presentation = getVaultPresentation();
      return presentation ? presentation.editorStatus.subscribe(listener) : () => {};
    },
    readActiveNote: () => getActiveNote(),
    readZoomLevel: () => {
      const val = hostPresentation.settingsData.getRaw("zoomLevel");
      return typeof val === "number" ? val : ZOOM_BOUNDS.default;
    },
    readEditorFontSize: () => {
      const val = hostPresentation.settingsData.getRaw("editorFontSize");
      return typeof val === "number" ? val : EDITOR_FONT_SIZE_BOUNDS.default;
    },
    subscribeSettings: (listener) =>
      hostPresentation.settingsData.subscribe(listener),
    defaultZoomLevel: ZOOM_BOUNDS.default,
    defaultEditorFontSize: EDITOR_FONT_SIZE_BOUNDS.default,
  };
}

export function createNativeZoomIndicatorSource(
  hostPresentation: HostPresentation,
): ZoomIndicatorSource {
  return hostPresentation.zoomIndicator;
}
