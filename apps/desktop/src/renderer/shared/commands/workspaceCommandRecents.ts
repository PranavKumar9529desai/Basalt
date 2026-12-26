import {
  createRecentCommandsStore,
  type RecentCommandsStore,
  type RecentStorageAdapter,
} from "@workspace/commands/pure";
import { setRecentStorageAdapter } from "@workspace/commands/pure";

export interface WorkspaceCommandRecentsController {
  getRecent(): string[];
  hydrate(initialRecents: readonly string[] | undefined): void;
  setRecent(ids: readonly string[]): void;
  record(id: string): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

/**
 * Creates the vault runtime's recent-command store, binds it as the active
 * adapter, and returns an explicit disposer so a disposed runtime cannot be
 * written through or invoke its old persist callback.
 */
export function initWorkspaceCommandRecents(
  initialRecents: readonly string[] | undefined,
  onPersist: (ids: string[]) => void,
): WorkspaceCommandRecentsController {
  const store: RecentCommandsStore = createRecentCommandsStore(
    initialRecents ?? [],
  );
  let disposed = false;

  const adapter: RecentStorageAdapter = {
    getRecent: () => (disposed ? [] : store.getRecent()),
    setRecent: (ids) => {
      if (disposed) return;
      store.setRecent(ids);
      if (!disposed) onPersist([...store.getRecent()]);
    },
    subscribe: (listener) =>
      disposed ? () => {} : store.subscribe(listener),
  };
  const releaseAdapter = setRecentStorageAdapter(adapter);

  return {
    getRecent: () => (disposed ? [] : store.getRecent()),
    hydrate(ids): void {
      if (disposed) return;
      store.setRecent([...(ids ?? [])]);
    },
    setRecent(ids): void {
      adapter.setRecent([...ids]);
    },
    record(id): void {
      adapter.setRecent([
        id,
        ...store.getRecent().filter((recentId) => recentId !== id),
      ]);
    },
    clear: () => adapter.setRecent([]),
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
