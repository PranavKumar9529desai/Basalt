import { ObsidianImportToast } from "@workspace/ui/components/obsidian-import-toast";
import { useObsidianImport } from "../hooks/useObsidianImport";
import type { AppliedSettingsReport } from "../types";

export interface ObsidianImportPromptProps {
  vaultPath: string | undefined;
  ready: boolean;
  indexingSettled: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
}

export function ObsidianImportPrompt(props: ObsidianImportPromptProps) {
  const importState = useObsidianImport(props);
  const status = importState.status;
  if (!status || status.state !== "pending") return null;

  const readyKeys = status.plan.entries
    .filter((entry) => entry.status === "ready")
    .map((entry) => entry.key);
  const conflictKeys = status.plan.entries
    .filter((entry) => entry.status === "conflict")
    .map((entry) => entry.key);

  return (
    <ObsidianImportToast
      appSettings={status.plan.counts.app_settings}
      vaultSettings={status.plan.counts.vault_settings}
      conflicts={status.plan.counts.conflicts}
      readyKeys={readyKeys}
      conflictKeys={conflictKeys}
      dontAskAgain={importState.dontAskAgain}
      busy={importState.busy}
      error={importState.error}
      onDontAskAgainChange={importState.setDontAskAgain}
      onApply={importState.apply}
      onNotNow={importState.notNow}
    />
  );
}
