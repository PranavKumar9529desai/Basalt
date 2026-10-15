const STORAGE_KEY = "basalt:pinned-commands";
let memoryPinned: string[] = [];

function read(): string[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = value ? JSON.parse(value) : memoryPinned;
    return Array.isArray(parsed) ? [...new Set(parsed.filter((id): id is string => typeof id === "string"))] : [];
  } catch {
    return memoryPinned;
  }
}

function write(ids: string[]): void {
  memoryPinned = ids;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Keep the session copy when storage is unavailable.
  }
}

export function getPinnedCommands(): string[] {
  return read();
}

export function togglePinnedCommand(id: string): void {
  const pinned = read();
  write(pinned.includes(id) ? pinned.filter((pinnedId) => pinnedId !== id) : [...pinned, id]);
}

export function isPinnedCommand(id: string): boolean {
  return read().includes(id);
}
