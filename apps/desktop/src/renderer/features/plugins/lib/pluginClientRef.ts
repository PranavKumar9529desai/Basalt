import type { PluginRegistrySnapshot } from "./registry";
import {
  createPluginClientState,
  type PluginHostClientLike,
  type PluginViewSnapshot,
} from "./pluginClientState";

export type {
  PluginHostClientLike,
  PluginViewSnapshot,
} from "./pluginClientState";

const state = createPluginClientState();

export function bindPluginHostClient(
  client: PluginHostClientLike | null,
): () => void {
  return state.bindPluginHostClient(client);
}

export function getPluginHostClient(): PluginHostClientLike | null {
  return state.getPluginHostClient();
}

export function subscribePluginHostClient(listener: () => void): () => void {
  return state.subscribePluginHostClient(listener);
}

export function getPluginRegistrySnapshot(): PluginRegistrySnapshot {
  return state.getPluginRegistrySnapshot();
}

export function getPluginViewSnapshot(): PluginViewSnapshot {
  return state.getPluginViewSnapshot();
}

/** Clear the active vault plugin-host binding and its listeners (vault close/switch). */
export function resetPluginClientState(): void {
  state.reset();
}
