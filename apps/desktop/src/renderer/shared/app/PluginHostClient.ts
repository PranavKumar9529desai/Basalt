import type {
  CodedTransportError,
  SendOptions,
  TransportErrorCode,
  TransportOutcome,
} from "@workspace/platform";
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

/** Send slice of the direct-port transport (ADR-0140 decisions 9–11): coded
 * outcomes, per-request deadline/abort via `SendOptions`, no thrown strings. */
export interface PluginSendTransport {
  send<T = unknown>(
    command: string,
    args?: Record<string, unknown>,
    options?: SendOptions,
  ): Promise<TransportOutcome<T>>;
}

/** A failed plugin-host call as a throwable: carries the transport code. */
export class PluginTransportError extends Error {
  readonly code: TransportErrorCode;
  readonly endpoint: string;

  constructor(error: CodedTransportError) {
    super(error.message);
    this.name = "PluginTransportError";
    this.code = error.code;
    this.endpoint = error.endpoint;
  }
}

type SendFn = PluginSendTransport["send"];

/** Adapt the legacy query transport onto `send` until boot wiring (#508)
 * hands this client a direct transport; thrown errors become coded outcomes. */
function adaptLegacyTransport(transport: CoreTransport): SendFn {
  const query = transport.query.bind(transport) as (
    endpoint: string,
    args?: Record<string, unknown>,
  ) => Promise<unknown>;
  return async <T = unknown>(
    command: string,
    args?: Record<string, unknown>,
    options?: SendOptions,
  ): Promise<TransportOutcome<T>> => {
    if (options?.signal?.aborted) {
      return {
        ok: false,
        error: { code: "aborted", endpoint: command, message: "request aborted" },
      };
    }
    try {
      const value = await query(command, args);
      return { ok: true, value: value as T };
    } catch (err) {
      return {
        ok: false,
        error: {
          code: "internal",
          endpoint: command,
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  };
}

function resolveSendFn(
  transport: PluginSendTransport | CoreTransport,
): SendFn {
  if (
    "send" in transport &&
    typeof (transport as PluginSendTransport).send === "function"
  ) {
    return (transport as PluginSendTransport).send.bind(transport);
  }
  return adaptLegacyTransport(transport as CoreTransport);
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
  private readonly sendFn: SendFn;
  private readonly abortController = new AbortController();
  private revisionValue = 0;
  private resetEpoch = 0;
  private disposed = false;
  private loading = false;
  private loadError: string | null = null;
  private loadErrorCode: TransportErrorCode | null = null;

  constructor(
    transport: PluginSendTransport | CoreTransport,
    events?: PluginHostEventsLike,
  ) {
    this.sendFn = resolveSendFn(transport);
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
    this.abortController.abort();
    this.resetEpoch += 1;
    for (const off of this.unsubscribeEvents.splice(0)) off();
    this.listeners.clear();
  }

  private send<T = unknown>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<TransportOutcome<T>> {
    return this.sendFn<T>(command, args, { signal: this.abortController.signal });
  }

  private unwrap<T>(outcome: TransportOutcome<T>): T {
    if (!outcome.ok) throw new PluginTransportError(outcome.error);
    return outcome.value;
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

  /** Code of the last failed load/toggle, when the failure carried one. */
  get errorCode(): TransportErrorCode | null {
    return this.loadErrorCode;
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
    this.loadErrorCode = null;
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
    this.loadErrorCode = null;
    this.notify();
    const outcome = await this.send<PluginInfo[]>("list_plugins");
    if (this.disposed || epoch !== this.resetEpoch) {
      return this.snapshot.plugins;
    }
    if (!outcome.ok) {
      console.error("[plugins] list_plugins error:", outcome.error);
      this.loading = false;
      this.loadError = "Failed to load plugins.";
      this.loadErrorCode = outcome.error.code;
      this.notify();
      return this.snapshot.plugins;
    }
    this.snapshot = withPlugins(this.snapshot, outcome.value);
    this.loading = false;
    this.notify();
    return this.snapshot.plugins;
  }

  /** Pull the plugin list without caching; rejects with the coded error. */
  async list(): Promise<PluginInfo[]> {
    return this.unwrap(await this.send<PluginInfo[]>("list_plugins"));
  }

  listPlugins(): Promise<PluginInfo[]> {
    return this.list();
  }

  /** Pull the plugin list, cache it, and return it. Disposed-safe: a toggle
   * landing after dispose/reset leaves the snapshot and listeners untouched. */
  async setEnabled(id: string, enabled: boolean): Promise<PluginInfo[]> {
    if (this.disposed) return this.snapshot.plugins;
    const epoch = this.resetEpoch;
    const outcome = await this.send<PluginInfo[]>("set_plugin_enabled", {
      id,
      enabled,
    });
    if (this.disposed || epoch !== this.resetEpoch) {
      return this.snapshot.plugins;
    }
    if (!outcome.ok) {
      console.error("[plugins] set_plugin_enabled error:", outcome.error);
      this.loadError = "Failed to toggle plugin.";
      this.loadErrorCode = outcome.error.code;
      this.notify();
      return this.snapshot.plugins;
    }
    const hadError = this.loadError !== null;
    this.loadError = null;
    this.loadErrorCode = null;
    const before = this.snapshot;
    this.commit(withPlugins(this.snapshot, outcome.value));
    if (hadError && this.snapshot === before) this.notify();
    return outcome.value;
  }

  async runCommand(commandId: string): Promise<void> {
    this.unwrap(
      await this.send<void>("run_plugin_command", {
        command_id: commandId,
      }),
    );
  }

  async dispatchEvent(event: string, payload: string): Promise<void> {
    this.unwrap(
      await this.send<void>("dispatch_plugin_event", {
        event,
        payload,
      }),
    );
  }

  async promptResult(promptId: number, value: string | null): Promise<void> {
    this.unwrap(
      await this.send<void>("plugin_ui_prompt_result", {
        prompt_id: promptId,
        value,
      }),
    );
  }
}
