import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { expectSuccess, queries } from "@workspace/platform";
import { resetSettings } from "../../features/settings";
import { requestObsidianImport } from "../../features/onboarding";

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
          const status = await queries
            .plan_obsidian_import({ force: false })
            .then(expectSuccess);
          if (status.state !== "applied") return;
          const report = await queries
            .revert_obsidian_import({ expected_generation: status.generation })
            .then(expectSuccess);
          resetSettings(report.removed);
        } catch (error) {
          console.error("Failed to revert Obsidian settings import:", error);
        }
      },
    }),
  ];
}
