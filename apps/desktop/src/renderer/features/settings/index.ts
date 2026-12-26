// Lazy UI entry for the settings feature.
export {
  settingsCommandDeclarations,
  type SettingsCommandHost,
} from "./lib/commands";
export { installAppearanceEffects } from "./lib/appearance-effects";
export {
  createSettingsBasaltView,
  type CreateSettingsBasaltViewOptions,
  type SettingsViewHost,
} from "./components/SettingsView.native";
export { mountThemePickerModal } from "./components/ThemePickerModal.native";
export { registerSettingsSections } from "./lib/registrations";
