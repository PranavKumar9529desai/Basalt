import { Emitter } from "@workspace/utils/pure";

const MAX_RECENT = 100;

export interface RecentStorageAdapter {
  getRecent: () => string[];
  setRecent: (ids: string[]) => void;
  subscribe?: (listener: RecentChangeListener) => () => void;
}

export type RecentChangeListener = () => void;

export interface RecentCommandsStore extends RecentStorageAdapter {
  setRecent: (ids: readonly string[]) => void;
  record: (id: string) => void;
  clear: () => void;
  subscribe: (listener: RecentChangeListener) => () => void;
  dispose: () => void;
}

export function normalizeRecentCommands(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
    if (normalized.length === MAX_RECENT) break;
  }
  return normalized;
}

/** Owns one recent-command history and its subscriptions for a runtime. */
export function createRecentCommandsStore(
  initialIds: readonly string[] = [],
): RecentCommandsStore {
  let current = normalizeRecentCommands(initialIds);
  const emitter = new Emitter<void>();
  let disposed = false;

  const getRecent = (): string[] => (disposed ? [] : current);
  const setRecent = (ids: readonly string[]): void => {
    if (disposed) return;
    current = normalizeRecentCommands(ids);
    emitter.fire();
  };

  return {
    getRecent,
    setRecent,
    record(id: string): void {
      const currentIds = getRecent();
      setRecent([id, ...currentIds.filter((recentId) => recentId !== id)]);
    },
    clear: () => setRecent([]),
    subscribe(listener) {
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

let activeAdapter: RecentStorageAdapter | null = null;

export function subscribeRecentCommands(
  listener: RecentChangeListener,
): () => void {
  const adapter = activeAdapter;
  if (!adapter?.subscribe) return () => {};
  return adapter.subscribe(listener);
}

/** Installs the active runtime's adapter; disposing clears only that binding. */
export function setRecentStorageAdapter(
  adapter: RecentStorageAdapter | null,
): () => void {
  activeAdapter = adapter;
  if (!adapter) return () => {};
  return () => {
    if (activeAdapter === adapter) activeAdapter = null;
  };
}

export function getRecentCommands(): string[] {
  return activeAdapter ? activeAdapter.getRecent() : [];
}

export function setRecentCommands(ids: readonly string[]): void {
  activeAdapter?.setRecent(normalizeRecentCommands(ids));
}

export function recordRecentCommand(id: string): void {
  const current = getRecentCommands();
  setRecentCommands([id, ...current.filter((recentId) => recentId !== id)]);
}

export function clearRecentCommands(): void {
  setRecentCommands([]);
}
