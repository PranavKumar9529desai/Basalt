import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import { expectSuccess } from "@workspace/platform";
import { getSharedEndpoints } from "../session/bootTransport";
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
          const status = await getSharedEndpoints().queries
            .plan_obsidian_import({ force: false })
            .then(expectSuccess);
          if (status.state !== "applied") return;
          const report = await getSharedEndpoints().queries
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
