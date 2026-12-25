/**
 * Lazily imported vault-activation bundle for `BasaltHost` (ADR-0149 / ADR-0150).
 * Keeps legacy React views, Zustand feature stores, editor controllers, and
 * command contributions strictly out of the eager `main.ts` -> `BasaltHost`
 * static closure.
 */
import { getEditorControllerRegistry, useEditorStatusStore } from "../features/editor";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  useSettingsModalStore,
  useSettingsStore,
  ZOOM_BOUNDS,
} from "../features/settings";
import { useVaultModalStore, useVaultTreeStore } from "../features/vault";
import { openNote } from "../shared/actions/workspaceActions";
import { getActiveNote } from "../shared/hooks/useActiveNote";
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
  useVaultTreeStore.getState().resetTree();
}

export function notifyEditorStatus(message: string | null): void {
  getEditorControllerRegistry()?.notifyStatus?.(message);
}

export function registerVaultOverlayReset(overlayHost: OverlayHost): () => void {
  return overlayHost.registerResetHandler(() => {
    useVaultModalStore.getState().reset();
  });
}

export function createLegacyStatusBarSources(): StatusBarSources {
  return {
    readStats: () => {
      const state = useEditorStatusStore.getState();
      return state.selectionStats ?? state.docStats;
    },
    subscribeStats: (listener) => useEditorStatusStore.subscribe(listener),
    readActiveNote: () => getActiveNote(),
    readZoomLevel: () => {
      const val = useSettingsStore.getState().values.zoomLevel;
      return typeof val === "number" ? val : ZOOM_BOUNDS.default;
    },
    readEditorFontSize: () => {
      const val = useSettingsStore.getState().values.editorFontSize;
      return typeof val === "number" ? val : EDITOR_FONT_SIZE_BOUNDS.default;
    },
    subscribeSettings: (listener) => useSettingsStore.subscribe(listener),
    defaultZoomLevel: ZOOM_BOUNDS.default,
    defaultEditorFontSize: EDITOR_FONT_SIZE_BOUNDS.default,
  };
}

export function createLegacyZoomIndicatorSource(): ZoomIndicatorSource {
  return {
    getZoomIndicator: () => useSettingsModalStore.getState().zoomIndicator,
    subscribe: (listener) => useSettingsModalStore.subscribe(listener),
    reset: () =>
      useSettingsModalStore.setState({
        zoomIndicator: { label: null, visible: false },
      }),
  };
}
