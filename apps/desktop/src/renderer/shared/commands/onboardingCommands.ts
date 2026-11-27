import { commandService } from "@workspace/commands";
import { invoke } from "@workspace/platform";
import { resetSettings } from "../../features/settings";
import {
  requestObsidianImport,
  type ObsidianImportStatus,
} from "../../features/onboarding";

let registered = false;

/**
 * Registers this module's palette commands. Idempotent; called once from
 * `app-shell/contributions.ts` so importing a barrel never has side effects.
 */
export function registerOnboardingCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand("onboarding:import-obsidian", () => {
    void requestObsidianImport(true);
  });

  commandService.registerCommand("onboarding:revert-obsidian-import", async () => {
    try {
      const status = await invoke<ObsidianImportStatus>("plan_obsidian_import", {
        force: false,
      });
      if (status.state !== "applied") return;
      const report = await invoke<{ removed: string[]; preserved: string[] }>(
        "revert_obsidian_import",
        { expected_generation: status.generation },
      );
      resetSettings(report.removed);
    } catch (error) {
      console.error("Failed to revert Obsidian settings import:", error);
    }
  });
}
