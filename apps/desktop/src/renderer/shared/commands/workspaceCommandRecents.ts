import {
  normalizeRecentCommands,
  setRecentStorageAdapter,
} from "@workspace/commands/pure";

/**
 * Wires the canonical recent-command store to the workspace snapshot adapter.
 *
 * Mirrors `workspacePins`: the adapter owns the hydrated history for the
 * active vault and reports every change through the persist callback.
 */
export function initWorkspaceCommandRecents(
  initialRecents: readonly string[] | undefined,
  onPersist: (ids: string[]) => void,
): void {
  let currentRecents = normalizeRecentCommands(initialRecents ?? []);

  setRecentStorageAdapter({
    getRecent: () => currentRecents,
    setRecent: (ids) => {
      currentRecents = normalizeRecentCommands(ids);
      onPersist([...currentRecents]);
    },
  });
}
