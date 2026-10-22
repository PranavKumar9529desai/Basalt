import { commandService } from "@workspace/commands";
import { invoke } from "@tauri-apps/api/core";
import { resetSettings } from "../../features/settings";
import { requestObsidianImport } from "../../features/onboarding/store";
import type { ObsidianImportStatus } from "../../features/onboarding/types";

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
      { expectedGeneration: status.generation },
    );
    resetSettings(report.removed);
  } catch (error) {
    console.error("Failed to revert Obsidian settings import:", error);
  }
});
