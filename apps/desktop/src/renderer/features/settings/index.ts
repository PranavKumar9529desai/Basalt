// Lazy UI entry for the settings feature.
export {
  settingsCommandDeclarations,
  type SettingsCommandHost,
} from "./lib/commands";
export { installAppearanceEffects } from "./lib/appearance-effects";
export { mountSettingsModal } from "./components/SettingsModal.native";
export { mountThemePickerModal } from "./components/ThemePickerModal.native";
export { registerSettingsSections } from "./lib/registrations";
