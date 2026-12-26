import {
  createPinnedCommandsStore,
  setPinnedStorageAdapter,
  type PinnedCommandsStore,
  type PinnedStorageAdapter,
} from "@workspace/commands/pure";

export interface WorkspacePinsController {
  getPinned(): string[];
  hydrate(initialPinned: readonly string[] | undefined): void;
  setPinned(ids: readonly string[]): void;
  toggle(id: string): void;
  isPinned(id: string): boolean;
  clear(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

/**
 * Creates the vault runtime's pinned-command store, binds it as the active
 * command-service/UI adapter, and returns an explicit disposer so teardown
 * clears the adapter and suppresses post-dispose persist callbacks.
 */
export function initWorkspacePins(
  initialPinned: readonly string[] | undefined,
  onPersist: (ids: string[]) => void,
): WorkspacePinsController {
  const store: PinnedCommandsStore = createPinnedCommandsStore(
    initialPinned ?? [],
  );
  let disposed = false;

  const adapter: PinnedStorageAdapter = {
    getPinned: () => (disposed ? [] : store.getPinned()),
    setPinned: (ids) => {
      if (disposed) return;
      store.setPinned(ids);
      if (!disposed) onPersist([...store.getPinned()]);
    },
    subscribe: (listener) =>
      disposed ? () => {} : store.subscribe(listener),
  };
  const releaseAdapter = setPinnedStorageAdapter(adapter);

  return {
    getPinned: () => (disposed ? [] : store.getPinned()),
    hydrate(ids): void {
      if (disposed) return;
      store.setPinned([...(ids ?? [])]);
    },
    setPinned(ids): void {
      adapter.setPinned([...ids]);
    },
    toggle(id): void {
      if (disposed) return;
      const current = store.getPinned();
      adapter.setPinned(
        current.includes(id)
          ? current.filter((pinnedId) => pinnedId !== id)
          : [...current, id],
      );
    },
    isPinned: (id) => !disposed && store.isPinned(id),
    clear: () => adapter.setPinned([]),
    subscribe: (listener) =>
      disposed ? () => {} : store.subscribe(listener),
    dispose(): void {
      if (disposed) return;
      disposed = true;
      releaseAdapter();
      store.dispose();
    },
  };
}
