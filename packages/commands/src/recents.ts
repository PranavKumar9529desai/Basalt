const STORAGE_KEY = "basalt:recent-commands";
const MAX_RECENT = 20;
let memoryRecent: string[] = [];

function read(): string[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = value ? JSON.parse(value) : memoryRecent;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return memoryRecent;
  }
}

function write(ids: string[]): void {
  memoryRecent = ids;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Keep the session copy when storage is unavailable.
  }
}

export function getRecentCommands(): string[] {
  return read();
}

export function recordRecentCommand(id: string): void {
  write([id, ...read().filter((recentId) => recentId !== id)].slice(0, MAX_RECENT));
}

export function clearRecentCommands(): void {
  write([]);
}
