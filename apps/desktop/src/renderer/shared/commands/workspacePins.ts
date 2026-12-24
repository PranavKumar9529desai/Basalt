import { getPinnedCommands, setPinnedStorageAdapter } from "@workspace/commands/pure";

/**
 * Wires the canonical pinned-command store to the workspace snapshot adapter.
 *
 * Lives with the command wiring, not in the editor feature: it touches only
 * `@workspace/commands` and the persist callback, so an editor import here
 * would drag the whole editor graph into the boot entry for no reason.
 */
export function initWorkspacePins(
  initialPinned: string[] | undefined,
  onPersist: (ids: string[]) => void,
): void {
  let currentPinned = initialPinned ? [...initialPinned] : getPinnedCommands();

  setPinnedStorageAdapter({
    getPinned: () => currentPinned,
    setPinned: (ids) => {
      currentPinned = [...ids];
      onPersist(currentPinned);
    },
  });
}
