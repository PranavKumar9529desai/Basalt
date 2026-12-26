/**
 * Lazily imported vault-activation bundle for `BasaltHost` (ADR-0149 / ADR-0150).
 * Keeps native views, feature stores, editor controllers, and command
 * contributions out of the eager `main.ts` -> `BasaltHost` static closure.
 */
import { getEditorControllerRegistry } from "../features/editor";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  ZOOM_BOUNDS,
} from "../features/settings/runtime";
import { openNote } from "../shared/actions/workspaceActions";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { getOptionalVaultPresentation } from "../shared/app/vaultPresentation";
import { getHostPresentation } from "../shared/app/hostPresentation";
import { syncVaultSwitchStoreFromHost } from "../shared/session/vaultSwitch";
import { createAppRuntime } from "./appRuntime";
import { runBootContributions } from "./contributions";
import { applyBootHostState, startHostTreeSeed } from "./hostHelpers";
import type { ZoomIndicatorSource } from "./hudChrome";
import type { OverlayHost } from "./overlayHost";
import type { StatusBarSources } from "./statusBarController";

export {
  applyBootHostState,
  createAppRuntime,
  openNote,
  runBootContributions,
  startHostTreeSeed,
  syncVaultSwitchStoreFromHost,
};

export function resetVaultTreeStore(): void {
  getOptionalVaultPresentation()?.vaultTree.store.getState().resetTree();
}

export function notifyEditorStatus(message: string | null): void {
  getEditorControllerRegistry()?.notifyStatus?.(message);
}

export function registerVaultOverlayReset(overlayHost: OverlayHost): () => void {
  return overlayHost.registerResetHandler(() => {
    getOptionalVaultPresentation()?.vaultModal.getState().reset();
  });
}

export function createNativeStatusBarSources(): StatusBarSources {
  const presentation = getHostPresentation();
  const readEditorStatus = () => {
    const runtime = getOptionalVaultPresentation();
    return runtime?.editorStatus.getState();
  };
  return {
    readStats: () => {
      const state = readEditorStatus();
      return state?.selectionStats ?? state?.docStats ?? null;
    },
    subscribeStats: (listener) => {
      const runtime = getOptionalVaultPresentation();
      return runtime
        ? runtime.editorStatus.subscribe(listener)
        : () => {};
    },
    readActiveNote: () => getActiveNote(),
    readZoomLevel: () => {
      const val = presentation.settingsData.getRaw("zoomLevel");
      return typeof val === "number" ? val : ZOOM_BOUNDS.default;
    },
    readEditorFontSize: () => {
      const val = presentation.settingsData.getRaw("editorFontSize");
      return typeof val === "number" ? val : EDITOR_FONT_SIZE_BOUNDS.default;
    },
    subscribeSettings: (listener) =>
      presentation.settingsData.subscribe(listener),
    defaultZoomLevel: ZOOM_BOUNDS.default,
    defaultEditorFontSize: EDITOR_FONT_SIZE_BOUNDS.default,
  };
}

export function createNativeZoomIndicatorSource(): ZoomIndicatorSource {
  const modal = getHostPresentation().settingsModal;
  return {
    getZoomIndicator: () => modal.getState().zoomIndicator,
    subscribe: (listener) => modal.subscribe(listener),
    reset: () => modal.resetZoomIndicatorForTest(),
  };
}
