import type {
  PluginEditorExtensionRegistration,
  PluginInfo,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
} from "../types";
import { parsePluginPayload } from "./parsePayload";
import {
  createPluginClientState,
  type PluginHostClientLike,
  type PluginViewSnapshot,
} from "./pluginClientState";
import {
  PluginEventBusCore,
  type PluginEventDispatch,
  type PluginEventHandler,
} from "./pluginEventBusCore";
import {
  contributionsFor,
  planPluginReconcile,
  type DynamicContributions,
  type PluginContributions,
  type ReconcilePlan,
} from "./reconcile";
import {
  emptyPluginRegistry,
  withEditorExtension,
  withInactivePluginsRemoved,
  withPlugins,
  withRibbonItem,
  withStatusBarItem,
  withoutEditorExtensions,
  withoutRibbonItem,
  withoutStatusBarItem,
  type PluginRegistrySnapshot,
} from "./registry";

export interface PluginsRuntimeOptions {
  dispatch?: PluginEventDispatch;
}

/**
 * Vault-scoped pure plugin controller: host-client binding state, registry
 * transitions, contribution reconciliation, payload parsing, and an isolated
 * event broker. Endpoints, React view hosts, and the global UI store stay
 * behind the lazy `index.ts` entry.
 */
export class PluginsRuntimeController {
  private readonly clientState = createPluginClientState();
  readonly eventBus: PluginEventBusCore;
  private registry: PluginRegistrySnapshot = emptyPluginRegistry();
  private readonly applied = new Map<string, PluginContributions>();
  private disposed = false;

  constructor(options: PluginsRuntimeOptions = {}) {
    this.eventBus = new PluginEventBusCore({
      hasActivePlugins: () =>
        this.active &&
        (this.clientState
          .getPluginHostClient()
          ?.plugins.some((plugin) => plugin.status.kind === "loaded") ??
          false),
      dispatch: options.dispatch,
    });
  }

  private get active(): boolean {
    return !this.disposed;
  }

  parsePayload(payload: unknown): unknown {
    return parsePluginPayload(payload);
  }

  getRegistrySnapshot(): PluginRegistrySnapshot {
    return this.registry;
  }

  setRegistrySnapshot(snapshot: PluginRegistrySnapshot): void {
    if (!this.active) return;
    this.registry = snapshot;
  }

  updatePlugins(plugins: PluginInfo[]): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withPlugins(this.registry, plugins);
    return this.registry;
  }

  upsertRibbonItem(item: PluginRibbonRegistration): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withRibbonItem(this.registry, item);
    return this.registry;
  }

  removeRibbonItem(pluginId: string, commandId: string): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withoutRibbonItem(this.registry, pluginId, commandId);
    return this.registry;
  }

  upsertStatusBarItem(
    item: PluginStatusBarRegistration,
  ): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withStatusBarItem(this.registry, item);
    return this.registry;
  }

  removeStatusBarItem(pluginId: string): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withoutStatusBarItem(this.registry, pluginId);
    return this.registry;
  }

  addEditorExtension(
    registration: PluginEditorExtensionRegistration,
  ): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withEditorExtension(this.registry, registration);
    return this.registry;
  }

  removeEditorExtensions(pluginId: string): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withoutEditorExtensions(this.registry, pluginId);
    return this.registry;
  }

  pruneInactivePlugins(
    activePluginIds: ReadonlySet<string>,
  ): PluginRegistrySnapshot {
    if (!this.active) return this.registry;
    this.registry = withInactivePluginsRemoved(
      this.registry,
      new Set(activePluginIds),
    );
    return this.registry;
  }

  contributionsFor(
    plugin: PluginInfo,
    dynamic: DynamicContributions,
  ): PluginContributions | null {
    return contributionsFor(plugin, dynamic);
  }

  planReconcile(
    plugins: readonly PluginInfo[],
    dynamic: DynamicContributions,
  ): ReconcilePlan {
    return planPluginReconcile(this.applied, plugins, dynamic);
  }

  /**
   * Plan and commit the applied-contribution map. Disposed plugins leave the
   * map; applied/changed plugins replace their previous entry.
   */
  applyReconcile(
    plugins: readonly PluginInfo[],
    dynamic: DynamicContributions,
  ): ReconcilePlan {
    const plan = planPluginReconcile(this.applied, plugins, dynamic);
    if (!this.active) return plan;
    for (const pluginId of plan.dispose) this.applied.delete(pluginId);
    for (const entry of plan.apply) {
      this.applied.set(entry.pluginId, entry.contributions);
    }
    return plan;
  }

  getAppliedContributions(pluginId: string): PluginContributions | undefined {
    return this.applied.get(pluginId);
  }

  appliedPluginIds(): string[] {
    return [...this.applied.keys()];
  }

  bindClient(client: PluginHostClientLike | null): () => void {
    if (!this.active) return () => {};
    return this.clientState.bindPluginHostClient(client);
  }

  getClient(): PluginHostClientLike | null {
    return this.active ? this.clientState.getPluginHostClient() : null;
  }

  subscribeClient(listener: () => void): () => void {
    if (!this.active) return () => {};
    return this.clientState.subscribePluginHostClient(listener);
  }

  getClientRegistrySnapshot(): PluginRegistrySnapshot {
    return this.clientState.getPluginRegistrySnapshot();
  }

  getPluginViewSnapshot(): PluginViewSnapshot {
    return this.clientState.getPluginViewSnapshot();
  }

  on(eventName: string, handler: PluginEventHandler): () => void {
    if (!this.active) return () => {};
    return this.eventBus.on(eventName, handler);
  }

  emitLocal(eventName: string, payload: unknown): void {
    if (!this.active) return;
    this.eventBus.emitLocal(eventName, payload);
  }

  emit(eventName: string, payload: unknown): void {
    if (!this.active) return;
    this.eventBus.emit(eventName, payload);
  }

  reset(): void {
    if (!this.active) return;
    this.registry = emptyPluginRegistry();
    this.applied.clear();
    this.eventBus.clear();
    this.clientState.reset();
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.registry = emptyPluginRegistry();
    this.applied.clear();
    this.eventBus.clear();
    this.clientState.reset();
  }
}

export function createPluginsRuntimeController(
  options?: PluginsRuntimeOptions,
): PluginsRuntimeController {
  return new PluginsRuntimeController(options);
}
