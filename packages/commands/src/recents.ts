const MAX_RECENT = 20;
let memoryRecents: string[] = [];

export function getRecentCommands(): string[] {
  return [...memoryRecents];
}

export function recordRecentCommand(id: string): void {
  memoryRecents = [id, ...memoryRecents.filter((recentId) => recentId !== id)].slice(0, MAX_RECENT);
}

export function clearRecentCommands(): void {
  memoryRecents = [];
}
