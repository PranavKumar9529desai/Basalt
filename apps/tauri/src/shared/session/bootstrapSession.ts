import { type BootResult, useVaultTreeStore } from "../../features/vault";
import { initSettings } from "../../features/settings";
import { restoreTabWorkspace, useRecentsStore } from "../../features/tabs";
import { initWorkspaceSnapshot } from "../workspacePersistence";
import { useWorkspaceToggleStore } from "../useWorkspaceToggleStore";
import { initWorkspacePins } from "../../features/editor";
import { appEventBridge } from "../events";

/**
 * Hydrates all client domain stores from the immutable BootResult in guaranteed
 * topological order before the first React render commit.
 *
 * Eliminates procedural store mutation scripting from route loaders (ADR-077).
 */
export function bootstrapSession(boot: BootResult): void {
  // 1. Settings state (theme, font, user prefs)
  initSettings(boot.settings);

  // 2. Tab workspace hierarchy (panes, tabs, active leaves)
  restoreTabWorkspace({
    workspace: boot.workspace,
    vaultPath: boot.vault_path ?? undefined,
  });

  // 3. Snapshot anchor for debounced persistence
  initWorkspaceSnapshot(boot.workspace);

  // 4. Normalize recent file paths for the active vault
  if (boot.vault_path) {
    useRecentsStore.getState().normalizePathsForVault(boot.vault_path);
  }

  // 5. Toggle store & pinned commands synchronization
  const initialPinned = boot.workspace?.pinnedCommands ?? [];
  useWorkspaceToggleStore.getState().initFromSnapshot({
    pinnedCommands: initialPinned,
  });
  initWorkspacePins(initialPinned, (ids) => {
    useWorkspaceToggleStore.getState().set("pinnedCommands", ids);
  });

  // 6. Update session path on the event bridge
  appEventBridge.setSession(boot.vault_path);

  // 7. Initialize open folders in vault tree store
  if (boot.workspace?.treeExpandedFolders) {
    useVaultTreeStore.getState().setOpenFolders(boot.workspace.treeExpandedFolders);
  }
}
