import { commandService } from "@workspace/commands";
import type { ThemeId } from "@workspace/theme/manifest";
import { useSettingsModalStore } from "../store";
import { useSettingsStore } from "./settings-data";
import { useLiveThemePreviewStore } from "./useLiveThemePreview";

commandService.registerCommand(
  "app:open-settings",
  useSettingsModalStore.getState().open,
);

commandService.registerCommand("theme:open-picker", () => {
  const currentTheme =
    (useSettingsStore.getState().values.theme as ThemeId) || "dark";
  useLiveThemePreviewStore.getState().open(currentTheme);
});

