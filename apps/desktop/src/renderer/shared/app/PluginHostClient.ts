import type { CoreTransport } from "./transport";
import type { VaultResetPayload } from "./types";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts outside the boot graph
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
} from "../../features/plugins/lib/registry";
import type {
  PluginEditorExtensionRegistration,
  PluginInfo,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
} from "../../features/plugins/types";

/** Payload of the `plugins:changed` hub event. `revision` bumps per mutation. */
export interface PluginsChangedPayload {
  revision: number;
}

/** Structural `app.events` slice the client uses: `vault:reset` in, `plugins:changed` out. */
export interface PluginHostEventsLike {
  on(
    topic: "vault:reset",
    listener: (payload: VaultResetPayload) => void,
  ): () => void;
  emit(topic: "plugins:changed", payload: PluginsChangedPayload): void;
}

/**
 * Plugin registry access on the hub. Transport pulls (`loadPlugins`,
 * `setEnabled`) cache the plugin list in a registry snapshot; getters read
 * that snapshot synchronously and `subscribe` listeners run after each
 * mutation. Push registrations (ribbon, status bar, editor extensions)
 * land through the mutators. With events attached, mutations emit
 * `plugins:changed` and `vault:reset` clears the snapshot.
 */
export class PluginHostClient {
  private snapshot: PluginRegistrySnapshot = emptyPluginRegistry();
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeEvents: Array<() => void> = [];
  private readonly events: PluginHostEventsLike | undefined;
  private revisionValue = 0;
  private resetEpoch = 0;
  private disposed = false;
  private loading = false;
  private loadError: string | null = null;

  constructor(
    private readonly transport: CoreTransport,
    events?: PluginHostEventsLike,
  ) {
    this.events = events;
    if (!events) return;
    this.unsubscribeEvents.push(
      events.on("vault:reset", () => {
        this.reset();
      }),
    );
  }

  /** Drop the `app.events` subscription and every snapshot listener. */
  dispose(): void {
    this.disposed = true;
    this.resetEpoch += 1;
    for (const off of this.unsubscribeEvents.splice(0)) off();
    this.listeners.clear();
  }

  get registry(): PluginRegistrySnapshot {
    return this.snapshot;
  }

  get plugins(): PluginInfo[] {
    return this.snapshot.plugins;
  }

  get ribbonItems(): PluginRibbonRegistration[] {
    return this.snapshot.ribbonItems;
  }

  get statusBarItems(): Record<string, PluginStatusBarRegistration> {
    return this.snapshot.statusBarItems;
  }

  get editorExtensions(): PluginEditorExtensionRegistration[] {
    return this.snapshot.editorExtensions;
  }

  get isLoading(): boolean {
    return this.loading;
  }

  get error(): string | null {
    return this.loadError;
  }

  get revision(): number {
    return this.revisionValue;
  }

  /** Run `listener` after each snapshot mutation; returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Clear every registry collection (vault teardown). */
  reset(): void {
    const hadState =
      this.loading ||
      this.loadError !== null ||
      this.snapshot.plugins.length > 0 ||
      this.snapshot.ribbonItems.length > 0 ||
      this.snapshot.editorExtensions.length > 0 ||
      Object.keys(this.snapshot.statusBarItems).length > 0;
    this.resetEpoch += 1;
    this.snapshot = emptyPluginRegistry();
    this.loading = false;
    this.loadError = null;
    if (hadState) this.notify();
  }

  private notify(): void {
    this.revisionValue += 1;
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch (err) {
        console.error("[PluginHostClient] listener error:", err);
      }
    }
    this.events?.emit("plugins:changed", { revision: this.revisionValue });
  }

  private commit(next: PluginRegistrySnapshot): void {
    if (next === this.snapshot) return;
    this.snapshot = next;
    this.notify();
  }

  /** Replace the cached plugin list. */
  setPlugins(plugins: PluginInfo[]): void {
    this.commit(withPlugins(this.snapshot, plugins));
  }

  addRibbonItem(item: PluginRibbonRegistration): void {
    this.commit(withRibbonItem(this.snapshot, item));
  }

  removeRibbonItem(pluginId: string, commandId: string): void {
    this.commit(withoutRibbonItem(this.snapshot, pluginId, commandId));
  }

  setStatusBarItem(item: PluginStatusBarRegistration): void {
    this.commit(withStatusBarItem(this.snapshot, item));
  }

  removeStatusBarItem(pluginId: string): void {
    this.commit(withoutStatusBarItem(this.snapshot, pluginId));
  }

  addEditorExtension(registration: PluginEditorExtensionRegistration): void {
    this.commit(withEditorExtension(this.snapshot, registration));
  }

  removeEditorExtensions(pluginId: string): void {
    this.commit(withoutEditorExtensions(this.snapshot, pluginId));
  }

  cleanupInactivePlugins(activePluginIds: Set<string>): void {
    this.commit(withInactivePluginsRemoved(this.snapshot, activePluginIds));
  }

  /** Pull the plugin list and cache it as the snapshot. */
  async loadPlugins(): Promise<PluginInfo[]> {
    if (this.disposed) return this.snapshot.plugins;
    const epoch = this.resetEpoch;
    this.loading = true;
    this.loadError = null;
    this.notify();
    try {
      const plugins: PluginInfo[] = await this.transport.query("list_plugins");
      if (this.disposed || epoch !== this.resetEpoch) {
        return this.snapshot.plugins;
      }
      this.snapshot = withPlugins(this.snapshot, plugins);
      this.loading = false;
      this.notify();
      return this.snapshot.plugins;
    } catch (err) {
      if (this.disposed || epoch !== this.resetEpoch) {
        return this.snapshot.plugins;
      }
      console.error("[plugins] list_plugins error:", err);
      this.loading = false;
      this.loadError = "Failed to load plugins.";
      this.notify();
      return this.snapshot.plugins;
    }
  }

  list<T = PluginInfo[]>(): Promise<T> {
    return this.transport.query<"list_plugins", T>("list_plugins");
  }

  listPlugins<T = PluginInfo[]>(): Promise<T> {
    return this.list<T>();
  }

  /** Pull the plugin list, cache it, and return it. */
  async setEnabled(id: string, enabled: boolean): Promise<PluginInfo[]> {
    if (this.disposed) return this.snapshot.plugins;
    const epoch = this.resetEpoch;
    let plugins: PluginInfo[];
    try {
      plugins = await this.transport.query("set_plugin_enabled", {
        id,
        enabled,
      });
    } catch (err) {
      if (this.disposed || epoch !== this.resetEpoch) {
        return this.snapshot.plugins;
      }
      console.error("[plugins] set_plugin_enabled error:", err);
      this.loadError = "Failed to toggle plugin.";
      this.notify();
      return this.snapshot.plugins;
    }
    if (this.disposed || epoch !== this.resetEpoch) {
      return this.snapshot.plugins;
    }
    const hadError = this.loadError !== null;
    this.loadError = null;
    const before = this.snapshot;
    this.commit(withPlugins(this.snapshot, plugins));
    if (hadError && this.snapshot === before) this.notify();
    return plugins;
  }

  runCommand(commandId: string): Promise<void> {
    return this.transport.query<"run_plugin_command", void>(
      "run_plugin_command",
      {
        command_id: commandId,
      },
    );
  }

  dispatchEvent(event: string, payload: string): Promise<void> {
    return this.transport.query<"dispatch_plugin_event", void>(
      "dispatch_plugin_event",
      {
        event,
        payload,
      },
    );
  }

  promptResult(promptId: number, value: string | null): Promise<void> {
    return this.transport.query<"plugin_ui_prompt_result", void>(
      "plugin_ui_prompt_result",
      {
        prompt_id: promptId,
        value,
      },
    );
  }
}
