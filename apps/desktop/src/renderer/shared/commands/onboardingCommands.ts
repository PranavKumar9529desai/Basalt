import { getLiveEndpoints } from "../session/liveEndpoints";
import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import { expectSuccess } from "@workspace/platform";
import { getHostPresentation } from "../app/hostPresentation";
import { getVaultPresentation } from "../app/vaultPresentation";

export function onboardingCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("onboarding:import-obsidian", {
      available: () => true,
      action: () => {
        void getVaultPresentation().onboarding.requestObsidianImport(true);
      },
    }),
    commandDeclaration("onboarding:revert-obsidian-import", {
      available: () => true,
      action: async () => {
        try {
          const status = await getLiveEndpoints().queries
            .plan_obsidian_import({ force: false })
            .then(expectSuccess);
          if (status.state !== "applied") return;
          const report = await getLiveEndpoints().queries
            .revert_obsidian_import({ expected_generation: status.generation })
            .then(expectSuccess);
          getHostPresentation().settingsData.reset(report.removed);
        } catch (error) {
          console.error("Failed to revert Obsidian settings import:", error);
        }
      },
    }),
  ];
}
