import { getPinnedCommands, setPinnedStorageAdapter } from "@workspace/commands";

let currentPinned: string[] = [];

export function initWorkspacePins(
  initialPinned: string[] | undefined,
  onPersist: (ids: string[]) => void,
): void {
  currentPinned = initialPinned ? [...initialPinned] : getPinnedCommands();

  setPinnedStorageAdapter({
    getPinned: () => currentPinned,
    setPinned: (ids) => {
      currentPinned = [...ids];
      onPersist(currentPinned);
    },
  });
}
