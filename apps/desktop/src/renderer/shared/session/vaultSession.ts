import { expectSuccess } from "@workspace/platform";
import { getSharedEndpoints } from "./bootTransport";
import { getActiveBasaltHost } from "./hostRef";
import { switchVaultOrchestrated } from "./vaultSwitch";

/**
 * Session-level vault lifecycle operations. These work before a vault runtime
 * exists (the VaultSplash chooser) as well as after one is loaded, delegating
 * to `BasaltHost` when active so switches/creates run without a router.
 */

/** Open the host's vault-folder picker and return the chosen path, or null. */
async function openVaultDialog(): Promise<string | null> {
  return expectSuccess(
    await getSharedEndpoints().hostCommands.open_vault_dialog(),
  );
}

/** Prompt for a vault folder and switch to it. Returns false on cancel/failure. */
export async function pickAndSetVault(
  onActivated?: () => Promise<unknown> | void,
  onChosen?: (path: string) => void,
): Promise<boolean> {
  const chosen = await openVaultDialog();
  if (!chosen) return false;
  onChosen?.(chosen);
  return switchVaultOrchestrated(chosen, onActivated);
}

export async function createNewVault(
  parentPath: string,
  name: string,
  onActivated?: () => Promise<unknown> | void,
): Promise<void> {
  const host = getActiveBasaltHost();
  if (host && !onActivated) {
    await host.createNewVault(parentPath, name);
    return;
  }
  await getSharedEndpoints()
    .queries.create_new_vault({ parent_path: parentPath, name })
    .then(expectSuccess);
  if (onActivated) await onActivated();
}

export async function getDefaultVaultParent(): Promise<string | null> {
  try {
    return await getSharedEndpoints()
      .queries.get_default_vault_parent()
      .then(expectSuccess);
  } catch {
    return null;
  }
}

export async function pickVaultParent(): Promise<string | null> {
  return expectSuccess(
    await getSharedEndpoints().hostCommands.open_vault_dialog({
      title: "Choose location for new vault",
    }),
  );
}
