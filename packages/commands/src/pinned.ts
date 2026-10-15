export interface PinnedStorageAdapter {
  getPinned: () => string[];
  setPinned: (ids: string[]) => void;
}

let activeAdapter: PinnedStorageAdapter | null = null;
let fallbackMemoryPinned: string[] = [];

export function setPinnedStorageAdapter(adapter: PinnedStorageAdapter | null): void {
  activeAdapter = adapter;
}

export function getPinnedCommands(): string[] {
  if (activeAdapter) return activeAdapter.getPinned();
  return fallbackMemoryPinned;
}

export function setPinnedCommands(ids: string[]): void {
  fallbackMemoryPinned = [...new Set(ids)];
  if (activeAdapter) {
    activeAdapter.setPinned(fallbackMemoryPinned);
  }
}

export function togglePinnedCommand(id: string): void {
  const current = getPinnedCommands();
  const next = current.includes(id)
    ? current.filter((pinnedId) => pinnedId !== id)
    : [...current, id];
  setPinnedCommands(next);
}

export function isPinnedCommand(id: string): boolean {
  return getPinnedCommands().includes(id);
}

export function clearPinnedCommands(): void {
  setPinnedCommands([]);
}
