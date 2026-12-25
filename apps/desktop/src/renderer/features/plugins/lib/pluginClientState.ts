import type { PluginInfo } from "../types";
import {
  emptyPluginRegistry,
  type PluginRegistrySnapshot,
} from "./registry";

/** Structural slice of `App.plugins` (`PluginHostClient`) consumed by feature hooks. */
export interface PluginHostClientLike {
  readonly registry: PluginRegistrySnapshot;
  readonly plugins: PluginInfo[];
  readonly isLoading: boolean;
  readonly error: string | null;
  subscribe(listener: () => void): () => void;
  loadPlugins(): Promise<PluginInfo[]>;
  setEnabled(id: string, enabled: boolean): Promise<PluginInfo[]>;
  list?(): Promise<PluginInfo[]>;
  runCommand?(commandId: string): Promise<void>;
  dispatchEvent?(event: string, payload: string): Promise<void>;
  promptResult?(promptId: number, value: string | null): Promise<void>;
}

/** Registry plus load state, cached so `useSyncExternalStore` sees transitions. */
export interface PluginViewSnapshot {
  registry: PluginRegistrySnapshot;
  plugins: PluginInfo[];
  isLoading: boolean;
  error: string | null;
}

export interface PluginClientState {
  bindPluginHostClient(client: PluginHostClientLike | null): () => void;
  getPluginHostClient(): PluginHostClientLike | null;
  subscribePluginHostClient(listener: () => void): () => void;
  getPluginRegistrySnapshot(): PluginRegistrySnapshot;
  getPluginViewSnapshot(): PluginViewSnapshot;
  reset(): void;
}

/**
 * Pure per-instance host-client binding state and identity-stable view cache.
 * The renderer singleton lives in `pluginClientRef.ts`; runtimes create an
 * isolated instance so reset/dispose leaves the UI binding undisturbed.
 */
export function createPluginClientState(): PluginClientState {
  let boundClient: PluginHostClientLike | null = null;
  const listeners = new Set<() => void>();
  let clientUnsub: (() => void) | null = null;

  const EMPTY_SNAPSHOT: PluginRegistrySnapshot = emptyPluginRegistry();
  const EMPTY_VIEW: PluginViewSnapshot = {
    registry: EMPTY_SNAPSHOT,
    plugins: EMPTY_SNAPSHOT.plugins,
    isLoading: false,
    error: null,
  };

  let cachedView: PluginViewSnapshot | null = null;
  let cachedViewClient: PluginHostClientLike | null = null;

  function emitChange(): void {
    for (const listener of Array.from(listeners)) {
      listener();
    }
  }

  function bindPluginHostClient(
    client: PluginHostClientLike | null,
  ): () => void {
    clientUnsub?.();
    clientUnsub = null;
    boundClient = client;
    if (client) {
      clientUnsub = client.subscribe(emitChange);
    }
    emitChange();
    return () => {
      if (boundClient !== client) return;
      clientUnsub?.();
      clientUnsub = null;
      boundClient = null;
      emitChange();
    };
  }

  return {
    bindPluginHostClient,
    getPluginHostClient(): PluginHostClientLike | null {
      return boundClient;
    },
    subscribePluginHostClient(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getPluginRegistrySnapshot(): PluginRegistrySnapshot {
      return boundClient?.registry ?? EMPTY_SNAPSHOT;
    },
    getPluginViewSnapshot(): PluginViewSnapshot {
      if (!boundClient) return EMPTY_VIEW;
      if (
        cachedView &&
        cachedViewClient === boundClient &&
        cachedView.registry === boundClient.registry &&
        cachedView.isLoading === boundClient.isLoading &&
        cachedView.error === boundClient.error
      ) {
        return cachedView;
      }
      cachedView = {
        registry: boundClient.registry,
        plugins: boundClient.plugins,
        isLoading: boundClient.isLoading,
        error: boundClient.error,
      };
      cachedViewClient = boundClient;
      return cachedView;
    },
    reset(): void {
      clientUnsub?.();
      clientUnsub = null;
      boundClient = null;
      cachedView = null;
      cachedViewClient = null;
      listeners.clear();
    },
  };
}
