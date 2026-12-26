import type { PluginViewSnapshot } from "./pluginClientState";
import type { PluginRegistrySnapshot } from "./registry";
import {
  createPluginClientState,
  type PluginClientState,
  type PluginHostClientLike,
} from "./pluginClientState";

export type {
  PluginHostClientLike,
  PluginViewSnapshot,
} from "./pluginClientState";

const EMPTY_PLUGIN_REGISTRY = Object.freeze({
  plugins: [],
  ribbonItems: [],
  statusBarItems: {},
  editorExtensions: [],
}) as unknown as PluginRegistrySnapshot;

const EMPTY_PLUGIN_VIEW = Object.freeze({
  registry: EMPTY_PLUGIN_REGISTRY,
  plugins: EMPTY_PLUGIN_REGISTRY.plugins,
  isLoading: false,
  error: null,
}) as unknown as PluginViewSnapshot;

let activeState: PluginClientState | null = null;

function ensureState(): PluginClientState {
  activeState ??= createPluginClientState();
  return activeState;
}

export function bindPluginHostClient(
  client: PluginHostClientLike | null,
): () => void {
  if (!client) {
    if (!activeState) return () => {};
    return activeState.bindPluginHostClient(null);
  }
  return ensureState().bindPluginHostClient(client);
}

export function getPluginHostClient(): PluginHostClientLike | null {
  return activeState?.getPluginHostClient() ?? null;
}

export function subscribePluginHostClient(listener: () => void): () => void {
  return activeState?.subscribePluginHostClient(listener) ?? (() => {});
}

export function getPluginRegistrySnapshot(): PluginRegistrySnapshot {
  return activeState?.getPluginRegistrySnapshot() ?? EMPTY_PLUGIN_REGISTRY;
}

export function getPluginViewSnapshot(): PluginViewSnapshot {
  return activeState?.getPluginViewSnapshot() ?? EMPTY_PLUGIN_VIEW;
}

/** Clear the active vault plugin-host binding and its listeners (vault close/switch). */
export function resetPluginClientState(): void {
  activeState?.reset();
  activeState = null;
}
