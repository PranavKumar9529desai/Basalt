import { applyThemeToDOM, runThemeTransition } from "@workspace/ui/lib/theme-transition";
import type { ThemeId } from "@workspace/theme/manifest";
import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import {
  createCommandPaletteStore,
  type CommandPaletteStore,
} from "../../features/editor/runtime";
import {
  createCommunityRosterStore,
  createLiveThemePreviewStore,
  createSettingsDataStore,
  createSettingsRegistry,
  type CommunityRosterStore,
  type LiveThemePreviewStore,
  type SettingsDataStore,
  type SettingsEventsLike,
  type SettingsClientLike,
  type SettingsRegistry,
  type ThemeTransitionShape,
} from "../../features/settings/runtime";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { openSettings } from "../actions/openSettings";
import { getActiveBasaltHost } from "../session/hostRef";
import {
  createVaultSwitchStore,
  type VaultSwitchStore,
} from "../session/vaultSwitchState";

const ZOOM_INDICATOR_DURATION_MS = 1200;

export interface ZoomIndicatorState {
  label: string | null;
  visible: boolean;
}

export interface ZoomIndicatorController {
  readonly state: ReadonlySignal<ZoomIndicatorState>;
  get(): ZoomIndicatorState;
  getState(): ZoomIndicatorState;
  getZoomIndicator(): ZoomIndicatorState;
  show(label: string): void;
  subscribe(listener: () => void): () => void;
  reset(): void;
  dispose(): void;
}

function createZoomIndicatorController(): ZoomIndicatorController {
  const stateSignal = signal<ZoomIndicatorState>({
    label: null,
    visible: false,
  });
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  return {
    state: stateSignal,
    get: () => stateSignal.peek(),
    getState: () => stateSignal.peek(),
    getZoomIndicator: () => stateSignal.peek(),
    show(label: string): void {
      clearTimer();
      stateSignal.set({ label, visible: true });
      hideTimer = setTimeout(() => {
        hideTimer = null;
        stateSignal.set({ ...stateSignal.peek(), visible: false });
      }, ZOOM_INDICATOR_DURATION_MS);
    },
    subscribe(listener: () => void): () => void {
      return stateSignal.subscribe(() => listener());
    },
    reset(): void {
      clearTimer();
      stateSignal.set({ label: null, visible: false });
    },
    dispose(): void {
      clearTimer();
    },
  };
}

export interface HostPresentation {
  readonly commandPalette: CommandPaletteStore;
  readonly settingsData: SettingsDataStore;
  readonly themePreview: LiveThemePreviewStore;
  readonly settingsRegistry: SettingsRegistry;
  readonly communityRoster: CommunityRosterStore;
  readonly vaultSwitch: VaultSwitchStore;
  readonly zoomIndicator: ZoomIndicatorController;
  showZoomIndicator(label: string): void;
  resetZoomIndicatorForTest(): void;
  openSettings(section?: string): void;
  bindSettingsClient(
    client: SettingsClientLike,
    events?: SettingsEventsLike,
  ): () => void;
  /** Close transient modals/preview and clear vault-scoped settings data. */
  resetForVaultSwitch(): void;
  dispose(): void;
}

function refreshEditorThemeCaches(): void {
  if (typeof document === "undefined") return;
  void import("@workspace/editor").then((m) => {
    m.clearMermaidCache();
    m.clearMathCache();
    document.dispatchEvent(new Event(m.MERMAID_APPEARANCE_EVENT));
  });
}

export function createHostPresentation(): HostPresentation {
  const commandPalette = createCommandPaletteStore();
  const settingsData = createSettingsDataStore();
  const settingsRegistry = createSettingsRegistry();
  const communityRoster = createCommunityRosterStore();
  const zoomIndicator = createZoomIndicatorController();
  const vaultSwitch = createVaultSwitchStore(() => {
    getActiveBasaltHost()?.dismissSwitchError();
  });
  const themePreview = createLiveThemePreviewStore({
    effects: {
      applyTheme: (themeId: ThemeId) => applyThemeToDOM(themeId),
      runTransition: (themeId, shape, origin, onComplete) =>
        runThemeTransition(themeId, shape, origin, onComplete),
      refreshEditorCaches: refreshEditorThemeCaches,
    },
    getTransitionShape: () =>
      settingsData.getRaw("themeTransitionShape") as
        | ThemeTransitionShape
        | undefined,
    setTheme: (themeId: ThemeId) => settingsData.write("theme", themeId),
  });

  return {
    commandPalette,
    settingsData,
    themePreview,
    settingsRegistry,
    communityRoster,
    vaultSwitch,
    zoomIndicator,
    showZoomIndicator(label: string): void {
      zoomIndicator.show(label);
    },
    resetZoomIndicatorForTest(): void {
      zoomIndicator.reset();
    },
    openSettings(section?: string): void {
      openSettings(section);
    },
    bindSettingsClient(client, events): () => void {
      return settingsData.bind(client, events);
    },
    resetForVaultSwitch(): void {
      const palette = commandPalette.getState();
      if (palette.open) palette.closePalette();
      zoomIndicator.reset();
      const preview = themePreview.getState();
      if (preview.isOpen) {
        if (preview.initialThemeId) preview.revert();
        else preview.close();
      } else {
        preview.close();
      }
      settingsData.resetForVaultSwitch();
    },
    dispose(): void {
      settingsRegistry.dispose();
      communityRoster.dispose();
      zoomIndicator.dispose();
      settingsData.dispose();
    },
  };
}

/**
 * Resolve the app-lifetime host presentation from the active host, falling
 * back to the runtime-owned presentation in standalone/test hosts.
 */
export function getOptionalHostPresentation(): HostPresentation | null {
  const host = getActiveBasaltHost();
  if (host?.services?.presentation) return host.services.presentation;
  const runtime = getAppRuntime();
  if (runtime?.hostPresentation) return runtime.hostPresentation;
  return null;
}

export function getHostPresentation(): HostPresentation {
  const presentation = getOptionalHostPresentation();
  if (!presentation) {
    throw new Error(
      "Host presentation is not available: no active BasaltHost or vault runtime.",
    );
  }
  return presentation;
}
