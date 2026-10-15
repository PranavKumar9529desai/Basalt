import { readStoredIds, writeStoredIds } from "./idStorage";

const STORAGE_KEY = "basalt:pinned-commands";

export function getPinnedCommands(): string[] {
  return readStoredIds(STORAGE_KEY);
}

export function togglePinnedCommand(id: string): void {
  const pinned = getPinnedCommands();
  writeStoredIds(STORAGE_KEY, pinned.includes(id) ? pinned.filter((pinnedId) => pinnedId !== id) : [...pinned, id]);
}

export function isPinnedCommand(id: string): boolean {
  return getPinnedCommands().includes(id);
}
