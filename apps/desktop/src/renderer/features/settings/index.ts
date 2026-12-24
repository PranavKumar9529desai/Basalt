// Lazy UI entry for the settings feature.

// lib/registrations is NOT imported here: this barrel is on the boot-critical
// path (mergeSettings, useSetting, AppearanceEffects), and the registrations
// pull every settings section (Hotkeys, Plugins, …) into the entry chunk.
// Boot idle-prefetches it after first paint; Overlays lazy-imports
// SettingsModal directly. lib/commands is small (two commandService
// registrations) and must be eager — the keybinding resolver skips
// unregistered command ids, so deferred registration silently dead-ends
// Ctrl+, / Ctrl+Shift+T and hides them from the palette.
// TEMPORARY (until T14): pre-existing compatibility exports for commands,
// components, stores, and settings helpers. Runtime API lives only in
// `./runtime`.
export { settingsCommandDeclarations } from "./lib/commands";
export { AppearanceEffects } from "./lib/appearance-effects";
export { ZoomIndicatorPill } from "./components/ZoomIndicatorPill";
export { applyThemeBundle } from "./lib/theme-bundle";
export { applyContrastLevel } from "./lib/contrast-level";
export { CommunityPluginContext } from "./lib/communityPluginContext";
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
