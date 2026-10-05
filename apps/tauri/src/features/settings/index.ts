// lib/commands + lib/registrations are NOT imported here: this barrel is on
// the boot-critical path (initSettings, useSetting, AppearanceEffects), and
// the registrations pull every settings section (Hotkeys, Plugins, …) into
// the entry chunk. Boot idle-prefetches both modules after first paint;
// Overlays lazy-imports SettingsModal directly.
export { AppearanceEffects } from "./lib/appearance-effects";
export { CommunityPluginContext } from "./lib/communityPluginContext";
export { useSettingsModalStore } from "./store";
export { useLiveThemePreviewStore } from "./lib/useLiveThemePreview";
export {
  getSetting,
  initSettings,
  setSetting,
  useSetting,
} from "./lib/settings-data";
export type { TabClickOpenBehavior } from "./lib/settings-data";
