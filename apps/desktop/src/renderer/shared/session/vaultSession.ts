import { expectSuccess } from "@workspace/platform";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { getSharedEndpoints } from "./bootTransport";
import { switchVaultOrchestrated } from "./vaultSwitch";

/**
 * Session-level vault lifecycle operations. These work before a vault runtime
 * exists (the VaultSplash chooser) as well as after one is loaded: endpoints
 * resolve through the shared boot/runtime seam, and route invalidation is
 * explicit for pre-runtime callers.
 */
export type InvalidateRoute = () => Promise<unknown> | void;

async function invalidateAfterVaultMutation(
  invalidateRoute?: InvalidateRoute,
): Promise<void> {
  if (invalidateRoute) await invalidateRoute();
  else await getAppRuntime()?.invalidateRoute?.();
}

/** Open the host's vault-folder picker and return the chosen path, or null. */
export async function openVaultDialog(): Promise<string | null> {
  return expectSuccess(await getSharedEndpoints().hostCommands.open_vault_dialog());
}

/** Switch to an already-chosen vault path through the canonical drain barrier. */
export async function switchVaultTo(
  path: string,
  invalidateRoute?: InvalidateRoute,
): Promise<boolean> {
  return invalidateRoute
    ? switchVaultOrchestrated(path, invalidateRoute)
    : switchVaultOrchestrated(path);
}

/** Prompt for a vault folder and switch to it. Returns false on cancel/failure. */
export async function pickAndSetVault(
  invalidateRoute?: InvalidateRoute,
): Promise<boolean> {
  const chosen = await openVaultDialog();
  if (!chosen) return false;
  return switchVaultTo(chosen, invalidateRoute);
}

export async function createNewVault(
  parentPath: string,
  name: string,
  invalidateRoute?: InvalidateRoute,
): Promise<void> {
  await getSharedEndpoints()
    .queries.create_new_vault({ parent_path: parentPath, name })
    .then(expectSuccess);
  await invalidateAfterVaultMutation(invalidateRoute);
}

export async function reindexVault(
  invalidateRoute?: InvalidateRoute,
): Promise<void> {
  await getSharedEndpoints().queries.reindex_vault().then(expectSuccess);
  await invalidateAfterVaultMutation(invalidateRoute);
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
