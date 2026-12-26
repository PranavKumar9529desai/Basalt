import { Emitter } from "@workspace/utils/pure";

export interface PinnedStorageAdapter {
  getPinned: () => string[];
  setPinned: (ids: string[]) => void;
  subscribe?: (listener: PinChangeListener) => () => void;
}

export type PinChangeListener = () => void;

export interface PinnedCommandsStore extends PinnedStorageAdapter {
  setPinned: (ids: string[]) => void;
  togglePinned: (id: string) => void;
  isPinned: (id: string) => boolean;
  clear: () => void;
  subscribe: (listener: PinChangeListener) => () => void;
  dispose: () => void;
}

/** Owns one pinned-command list and its subscriptions for a host/vault domain. */
export function createPinnedCommandsStore(
  initialIds: readonly string[] = [],
): PinnedCommandsStore {
  let current = [...new Set(initialIds)];
  const emitter = new Emitter<void>();
  let disposed = false;

  const getPinned = (): string[] => (disposed ? [] : current);
  const setPinned = (ids: string[]): void => {
    if (disposed) return;
    current = [...new Set(ids)];
    emitter.fire();
  };
  const togglePinned = (id: string): void => {
    const currentIds = getPinned();
    setPinned(
      currentIds.includes(id)
        ? currentIds.filter((pinnedId) => pinnedId !== id)
        : [...currentIds, id],
    );
  };

  return {
    getPinned,
    setPinned,
    togglePinned,
    isPinned: (id) => getPinned().includes(id),
    clear: () => setPinned([]),
    subscribe: (listener) => {
      const subscription = emitter.event(listener);
      return () => subscription.dispose();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      current = [];
      emitter.dispose();
    },
  };
}

let activeAdapter: PinnedStorageAdapter | null = null;

export function subscribePinnedCommands(listener: PinChangeListener): () => void {
  const adapter = activeAdapter;
  if (!adapter?.subscribe) return () => {};
  return adapter.subscribe(listener);
}

/** Installs the active runtime's adapter; disposing clears only that binding. */
export function setPinnedStorageAdapter(
  adapter: PinnedStorageAdapter | null,
): () => void {
  activeAdapter = adapter;
  if (!adapter) return () => {};
  return () => {
    if (activeAdapter === adapter) activeAdapter = null;
  };
}

export function getPinnedCommands(): string[] {
  return activeAdapter ? activeAdapter.getPinned() : [];
}

export function setPinnedCommands(ids: string[]): void {
  activeAdapter?.setPinned([...new Set(ids)]);
}

export function togglePinnedCommand(id: string): void {
  const current = getPinnedCommands();
  setPinnedCommands(
    current.includes(id)
      ? current.filter((pinnedId) => pinnedId !== id)
      : [...current, id],
  );
}

export function isPinnedCommand(id: string): boolean {
  return getPinnedCommands().includes(id);
}

export function clearPinnedCommands(): void {
  setPinnedCommands([]);
}
