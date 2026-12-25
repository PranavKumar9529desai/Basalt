// Lazy UI entry for the settings feature.
export { settingsCommandDeclarations } from "./lib/commands";
export { installAppearanceEffects, applyAppearanceValues } from "./lib/appearance-effects";
export {
  setCommunityPluginRoster,
  communityPluginsSignal,
  type CommunityPluginRoster,
} from "./lib/communityPluginContext";
export { useSettingsModalStore, showZoomIndicator } from "./store";
export { useLiveThemePreviewStore } from "./lib/useLiveThemePreview";
export {
  ZOOM_BOUNDS,
  EDITOR_FONT_SIZE_BOUNDS,
  stepBoundedSetting,
  resetBoundedSetting,
} from "./lib/settings-data";
export {
  bindSettingsClient,
  getSetting,
  SETTINGS_DEFAULTS,
  useSettingsStore,
  mergeSettings,
  resetSettings,
  setSetting,
  useSetting,
} from "./lib/settings-data";
export type { FileSortOrder } from "./lib/settings-data";
export { mountSettingsModal } from "./components/SettingsModal.native";
export { mountThemePickerModal } from "./components/ThemePickerModal.native";
export { settingsRegistry } from "./lib/registry";
export { registerSettingsSections } from "./lib/registrations";
