import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { ThemeId } from "@workspace/theme/manifest";
import { useSettingsModalStore } from "../store";
import { useSettingsStore } from "./settings-data";
import { useLiveThemePreviewStore } from "./useLiveThemePreview";

export function settingsCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("app:open-settings", {
      available: () => true,
      action: () => useSettingsModalStore.getState().open(),
      defaultKeybinding: "CmdOrCtrl+,",
    }),
    commandDeclaration("theme:open-picker", {
      available: () => true,
      action: () => {
        const currentTheme =
          (useSettingsStore.getState().values.theme as ThemeId) || "dark";
        useLiveThemePreviewStore.getState().open(currentTheme);
      },
      defaultKeybinding: "CmdOrCtrl+Shift+T",
    }),
  ];
}
