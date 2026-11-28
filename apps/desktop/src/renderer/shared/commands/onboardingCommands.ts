import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { invoke } from "@workspace/platform";
import { resetSettings } from "../../features/settings";
import {
  requestObsidianImport,
  type ObsidianImportStatus,
} from "../../features/onboarding";

export function onboardingCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("onboarding:import-obsidian", {
      available: () => true,
      action: () => {
        void requestObsidianImport(true);
      },
    }),
    commandDeclaration("onboarding:revert-obsidian-import", {
      available: () => true,
      action: async () => {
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
      },
    }),
  ];
}
