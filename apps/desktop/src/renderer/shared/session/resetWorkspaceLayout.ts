import { getLiveEndpoints } from "./liveEndpoints";
import { expectSuccess, type EndpointTables } from "@workspace/platform";

import type { WorkspaceSnapshot } from "../../features/vault/types";

/**
 * Clear the persisted tab layout while keeping everything else in the
 * workspace record (pinned commands, recents, expanded folders, graph state).
 *
 * Recovery path for a boot that fails on its own persisted state: the error
 * surface reloads into the same failure otherwise, and a desktop app with no
 * working surface and no settings access is unrecoverable for the user.
 *
 * Writes through the same endpoint the running app uses, so the next boot
 * hydrates registry defaults instead of the bad layout.
 */
export async function resetWorkspaceLayout(): Promise<void> {
  const queries = getLiveEndpoints().queries;
  let snapshot: WorkspaceSnapshot | undefined;
  try {
    snapshot = (await queries
      .get_workspace_snapshot()
      .then(expectSuccess)) as unknown as WorkspaceSnapshot;
  } catch (error) {
    // No vault open, or the core is gone — still write a clean record; the
    // endpoint creates one when the vault resolves.
    console.warn(
      "[boot] could not read the persisted workspace; writing a fresh one",
      error,
    );
  }

  const { tabs: _dropped, ...rest } = snapshot ?? { version: 1 };
  await queries
    .save_workspace_state({
      snapshot: rest as Parameters<
        EndpointTables["queries"]["save_workspace_state"]
      >[0]["snapshot"],
      immediate: true,
    })
    .then(expectSuccess);
}
