import { readStoredIds, writeStoredIds } from "./idStorage";

const STORAGE_KEY = "basalt:recent-commands";
const MAX_RECENT = 20;

export function getRecentCommands(): string[] {
  return readStoredIds(STORAGE_KEY);
}

export function recordRecentCommand(id: string): void {
  writeStoredIds(STORAGE_KEY, [id, ...getRecentCommands().filter((recentId) => recentId !== id)].slice(0, MAX_RECENT));
}

export function clearRecentCommands(): void {
  writeStoredIds(STORAGE_KEY, []);
}
