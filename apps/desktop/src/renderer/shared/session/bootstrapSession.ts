import { clearMermaidCache } from "@workspace/editor";
import { type BootResult, useVaultTreeStore } from "../../features/vault";
import { initSettings, applyThemeBundle } from "../../features/settings";
import { restoreTabWorkspace, useRecentsStore } from "../../features/tabs";
import {
  initWorkspaceSnapshot,
  triggerWorkspaceSave,
  withHydrationLock,
} from "../services/workspacePersistence";
import { disposeWorkspaceRuntime, startWorkspaceRuntime } from "./workspaceRuntime";
import { useSessionStore } from "./sessionStore";
import { clearAssetUrlCache } from "./workbenchServices";
import { initWorkspacePins } from "../../features/editor";
import { appEventBridge } from "../events";

/**
 * Hydrates all client domain stores from the immutable BootResult in guaranteed
 * topological order before the first React render commit.
 *
 * Eliminates procedural store mutation scripting from route loaders (ADR-077).
 * Each step is isolated: see `hydrateStep`.
 */
function hydrateStep(name: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    console.error(
      `[boot] ${name} failed; keeping defaults for that domain`,
      error,
    );
  }
}

export function bootstrapSession(boot: BootResult): void {
  // Always tear down any prior runtime first (covers createNewVault, reindexVault, etc.).
  disposeWorkspaceRuntime();
  clearAssetUrlCache();
  clearMermaidCache();
  useSessionStore.getState().setVaultPath(boot.vault_path ?? null);

  withHydrationLock(() => {
    // 1. Settings state (theme, font, user prefs)
    hydrateStep("settings", () => {
      initSettings(boot.settings, boot.vault_settings);
    });

    // 2. Tab workspace hierarchy (panes, tabs, active leaves)
    hydrateStep("tab workspace", () => {
      restoreTabWorkspace({
        workspace: boot.workspace,
        vaultPath: boot.vault_path ?? undefined,
      });
    });

    // 3. Snapshot anchor for debounced persistence
    hydrateStep("workspace snapshot anchor", () => {
      initWorkspaceSnapshot(boot.workspace);
    });

    // 4. Normalize recent file paths for the active vault
    hydrateStep("recent files", () => {
      if (boot.vault_path) {
        useRecentsStore.getState().normalizePathsForVault(boot.vault_path);
      }
    });

    // 5. Pinned commands: the canonical store is `@workspace/commands`; the
    // workspace snapshot persists it through the adapter installed here.
    hydrateStep("pinned commands", () => {
      const initialPinned = boot.workspace?.pinnedCommands ?? [];
      initWorkspacePins(initialPinned, () => {
        triggerWorkspaceSave();
      });
    });

    // 6. Update session path on the event bridge
    hydrateStep("event bridge session", () => {
      appEventBridge.setSession(boot.vault_path);
    });

    // 7. Initialize open folders in vault tree store
    hydrateStep("vault tree folders", () => {
      useVaultTreeStore
        .getState()
        .setOpenFolders(boot.workspace?.treeExpandedFolders ?? []);
    });

    // 8. Apply pre-compiled vault theme bundle from redb
    hydrateStep("theme bundle", () => {
      applyThemeBundle(boot.theme_bundle);
    });

    if (boot.vault_path) {
      startWorkspaceRuntime(boot);
    }
  });
}
