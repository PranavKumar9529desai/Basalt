import { applyThemeToDOM, runThemeTransition } from "@workspace/ui/lib/theme-transition";
import type { ThemeId } from "@workspace/theme/manifest";
import {
  createCommandPaletteStore,
  type CommandPaletteStore,
} from "../../features/editor/runtime";
import {
  createCommunityRosterStore,
  createLiveThemePreviewStore,
  createSettingsDataStore,
  createSettingsModalStore,
  createSettingsRegistry,
  type CommunityRosterStore,
  type LiveThemePreviewStore,
  type SettingsDataStore,
  type SettingsModalController,
  type SettingsEventsLike,
  type SettingsClientLike,
  type SettingsRegistry,
  type ThemeTransitionShape,
} from "../../features/settings/runtime";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { getActiveBasaltHost } from "../session/hostRef";
import {
  createVaultSwitchStore,
  type VaultSwitchStore,
} from "../session/vaultSwitchState";

export interface HostPresentation {
  readonly commandPalette: CommandPaletteStore;
  readonly settingsModal: SettingsModalController;
  readonly settingsData: SettingsDataStore;
  readonly themePreview: LiveThemePreviewStore;
  readonly settingsRegistry: SettingsRegistry;
  readonly communityRoster: CommunityRosterStore;
  readonly vaultSwitch: VaultSwitchStore;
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
  const settingsModal = createSettingsModalStore();
  const settingsData = createSettingsDataStore();
  const settingsRegistry = createSettingsRegistry();
  const communityRoster = createCommunityRosterStore();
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
    settingsModal,
    settingsData,
    themePreview,
    settingsRegistry,
    communityRoster,
    vaultSwitch,
    bindSettingsClient(client, events): () => void {
      return settingsData.bind(client, events);
    },
    resetForVaultSwitch(): void {
      const palette = commandPalette.getState();
      if (palette.open) palette.closePalette();
      const settings = settingsModal.getState();
      if (settings.isOpen) settings.close();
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
      settingsModal.dispose();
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
