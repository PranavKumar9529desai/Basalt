/**
 * Boot-safe runtime entry (ADR-0150): pure settings controller and
 * activation. React components, zustand stores, and endpoint persistence
 * stay behind the lazy `index.ts` entry.
 */
import {
  createSettingsController,
  type BoundedNumericSettingSpec,
  type SettingsController,
  type SettingsControllerOptions,
  type SettingsKey,
  type SettingsValues,
} from "./lib/settingsCore";

export {
  createSettingsDataStore,
  type SettingsDataStore,
} from "./lib/settings-data";
export {
  createLiveThemePreviewStore,
  type LiveThemePreviewDeps,
  type LiveThemePreviewEffects,
  type LiveThemePreviewState,
  type LiveThemePreviewStore,
} from "./lib/liveThemePreviewCore";
export {
  createSettingsRegistry,
  type SettingsRegistry,
} from "./lib/registry";
export {
  createCommunityRosterStore,
  type CommunityPluginRoster,
  type CommunityRosterStore,
} from "./lib/communityPluginContext";
export {
  applyContrastLevel,
} from "./lib/contrast-level";
export {
  applyThemeBundle,
  VAULT_THEME_BUNDLE_STYLE_ID,
} from "./lib/theme-bundle";
export {
  installAppearanceEffects as installSettingsAppearanceEffects,
} from "./lib/appearance-effects";
export {
  settingsCommandDeclarations as createSettingsCommandDeclarations,
} from "./lib/commands";
export {
  EDITOR_FONT_SIZE_BOUNDS,
  SETTINGS_DEFAULTS,
  ZOOM_BOUNDS,
} from "./lib/settingsCore";
export type {
  SettingsController,
  SettingsControllerOptions,
  SettingsPersist,
  SettingsClientLike,
  SettingsEventsLike,
  ThemeTransitionShape,
} from "./lib/settingsCore";

export interface SettingsRuntimeActivation {
  readonly id: "settings";
  readonly name: "settings";
  readonly controller: SettingsController;
  getSnapshot(): Readonly<Record<string, unknown>>;
  getSetting<K extends SettingsKey>(key: K): SettingsValues[K];
  setSetting<K extends SettingsKey>(key: K, value: SettingsValues[K]): void;
  mergeSettings(values: Record<string, unknown>): void;
  resetSettings(keys: readonly string[]): void;
  stepBoundedSetting(
    key: "zoomLevel" | "editorFontSize",
    delta: number,
    bounds: BoundedNumericSettingSpec,
  ): number;
  resetBoundedSetting(
    key: "zoomLevel" | "editorFontSize",
    bounds: BoundedNumericSettingSpec,
  ): number;
  subscribe(
    listener: (values: Readonly<Record<string, unknown>>) => void,
  ): () => void;
  reset(): void;
  dispose(): void;
}

export interface SettingsRuntimeDescriptor {
  readonly id: "settings";
  readonly name: "settings";
  activate(options?: SettingsControllerOptions): SettingsRuntimeActivation;
}

export function activateSettingsRuntime(
  options?: SettingsControllerOptions,
): SettingsRuntimeActivation {
  const controller = createSettingsController(options);
  return {
    id: "settings",
    name: "settings",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    getSetting: (key) => controller.getSetting(key),
    setSetting: (key, value) => controller.setSetting(key, value),
    mergeSettings: (values) => controller.mergeSettings(values),
    resetSettings: (keys) => controller.resetSettings(keys),
    stepBoundedSetting: (key, delta, bounds) =>
      controller.stepBoundedSetting(key, delta, bounds),
    resetBoundedSetting: (key, bounds) =>
      controller.resetBoundedSetting(key, bounds),
    subscribe: (listener) => controller.subscribe(listener),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const settingsRuntimeDescriptor: SettingsRuntimeDescriptor = Object.freeze({
  id: "settings",
  name: "settings",
  activate: activateSettingsRuntime,
});
