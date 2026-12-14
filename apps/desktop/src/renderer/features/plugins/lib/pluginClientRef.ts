import { emptyPluginRegistry, type PluginRegistrySnapshot } from "./registry";
import type { PluginInfo } from "../types";

/** Structural slice of `App.plugins` (`PluginHostClient`) consumed by feature hooks. */
export interface PluginHostClientLike {
  readonly registry: PluginRegistrySnapshot;
  readonly plugins: PluginInfo[];
  readonly isLoading: boolean;
  readonly error: string | null;
  subscribe(listener: () => void): () => void;
  loadPlugins(): Promise<PluginInfo[]>;
  setEnabled(id: string, enabled: boolean): Promise<PluginInfo[]>;
}

let boundClient: PluginHostClientLike | null = null;
const listeners = new Set<() => void>();
let clientUnsub: (() => void) | null = null;

const EMPTY_SNAPSHOT: PluginRegistrySnapshot = emptyPluginRegistry();

function emitChange(): void {
  for (const listener of Array.from(listeners)) {
    listener();
  }
}

export function bindPluginHostClient(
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

export function getPluginHostClient(): PluginHostClientLike | null {
  return boundClient;
}

export function subscribePluginHostClient(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPluginRegistrySnapshot(): PluginRegistrySnapshot {
  return boundClient?.registry ?? EMPTY_SNAPSHOT;
}
