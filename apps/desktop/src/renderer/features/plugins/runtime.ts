/**
 * Boot-safe runtime entry (ADR-0150): pure plugin client/registry/event
 * controller and activation. React hosts, zustand store, endpoint API, and
 * renderer-global bindings stay behind the lazy `index.ts` entry.
 */
import {
  createPluginsRuntimeController,
  type PluginsRuntimeController,
  type PluginsRuntimeOptions,
} from "./lib/pluginsRuntime";
import type { PluginInfo } from "./types";
import type { PluginHostClientLike } from "./lib/pluginClientState";
import type { DynamicContributions, ReconcilePlan } from "./lib/reconcile";
import type { PluginRegistrySnapshot } from "./lib/registry";

export type {
  PluginsRuntimeController,
  PluginsRuntimeOptions,
} from "./lib/pluginsRuntime";
export {
  createPluginsStore,
  type PluginsStore,
  type PluginsStoreDeps,
  type PluginsState,
} from "./store";

export interface PluginsRuntimeActivation {
  readonly id: "plugins";
  readonly name: "plugins";
  readonly controller: PluginsRuntimeController;
  parsePayload(payload: unknown): unknown;
  getRegistrySnapshot(): PluginRegistrySnapshot;
  setRegistrySnapshot(snapshot: PluginRegistrySnapshot): void;
  updatePlugins(plugins: PluginInfo[]): PluginRegistrySnapshot;
  applyReconcile(
    plugins: readonly PluginInfo[],
    dynamic: DynamicContributions,
  ): ReconcilePlan;
  bindClient(client: PluginHostClientLike | null): () => void;
  emitLocal(eventName: string, payload: unknown): void;
  emit(eventName: string, payload: unknown): void;
  reset(): void;
  dispose(): void;
}

export interface PluginsRuntimeDescriptor {
  readonly id: "plugins";
  readonly name: "plugins";
  activate(options?: PluginsRuntimeOptions): PluginsRuntimeActivation;
}

export function activatePluginsRuntime(
  options?: PluginsRuntimeOptions,
): PluginsRuntimeActivation {
  const controller = createPluginsRuntimeController(options);
  return {
    id: "plugins",
    name: "plugins",
    controller,
    parsePayload: (payload) => controller.parsePayload(payload),
    getRegistrySnapshot: () => controller.getRegistrySnapshot(),
    setRegistrySnapshot: (snapshot) => controller.setRegistrySnapshot(snapshot),
    updatePlugins: (plugins) => controller.updatePlugins(plugins),
    applyReconcile: (plugins, dynamic) =>
      controller.applyReconcile(plugins, dynamic),
    bindClient: (client) => controller.bindClient(client),
    emitLocal: (eventName, payload) =>
      controller.emitLocal(eventName, payload),
    emit: (eventName, payload) => controller.emit(eventName, payload),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const pluginsRuntimeDescriptor: PluginsRuntimeDescriptor = Object.freeze({
  id: "plugins",
  name: "plugins",
  activate: activatePluginsRuntime,
});
