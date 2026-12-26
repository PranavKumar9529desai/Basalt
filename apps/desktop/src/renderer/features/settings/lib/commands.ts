import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { ThemeId } from "@workspace/theme/manifest";
import type { SettingsDataStore } from "./settings-data";
import type { LiveThemePreviewStore } from "./liveThemePreviewCore";

export interface SettingsCommandHost {
  readonly openSettings?: (section?: string) => unknown;
  readonly settingsData: SettingsDataStore;
  readonly themePreview: LiveThemePreviewStore;
}

export function settingsCommandDeclarations(
  getHost: () => SettingsCommandHost,
): CommandDeclaration[] {
  return [
    commandDeclaration("app:open-settings", {
      available: () => true,
      action: () => {
        getHost().openSettings?.();
      },
      defaultKeybinding: "CmdOrCtrl+,",
    }),
    commandDeclaration("theme:open-picker", {
      available: () => true,
      action: () => {
        const host = getHost();
        const currentTheme =
          (host.settingsData.getRaw("theme") as ThemeId) || "dark";
        host.themePreview.getState().open(currentTheme);
      },
      defaultKeybinding: "CmdOrCtrl+Shift+T",
    }),
  ];
}
