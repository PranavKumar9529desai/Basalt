import { commandService } from "@workspace/commands";
import type { ThemeId } from "@workspace/theme/manifest";
import { useSettingsModalStore } from "../store";
import { useSettingsStore } from "./settings-data";
import { useLiveThemePreviewStore } from "./useLiveThemePreview";

let registered = false;

/**
 * Registers this module's palette commands. Idempotent; called once from
 * `app-shell/contributions.ts` so importing a barrel never has side effects.
 */
export function registerSettingsCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand(
    "app:open-settings",
    useSettingsModalStore.getState().open,
  );

  commandService.registerCommand("theme:open-picker", () => {
    const currentTheme =
      (useSettingsStore.getState().values.theme as ThemeId) || "dark";
    useLiveThemePreviewStore.getState().open(currentTheme);
  });
}
