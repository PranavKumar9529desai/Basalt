import type { CommandService } from "./CommandService";
import type { EventBus } from "./EventBus";
import type { MetadataClient } from "./MetadataClient";
import type { PluginHostClient } from "./PluginHostClient";
import type { SettingsClient } from "./SettingsClient";
import type { CoreTransport } from "./transport";
import type { VaultClient } from "./VaultClient";
import type { ViewRegistry } from "./ViewRegistry";

/**
 * The headless hub: one plain object owning events, transport, vault and
 * metadata clients, views, commands, settings and plugins. It is built by
 * `createApp({ transport })` and torn down deterministically by `dispose()`.
 */
export interface App {
  readonly events: EventBus;
  readonly transport: CoreTransport;
  readonly vault: VaultClient;
  readonly metadata: MetadataClient;
  readonly views: ViewRegistry;
  readonly commands: CommandService;
  readonly settings: SettingsClient;
  readonly plugins: PluginHostClient;
  /** Run the coalesced focus revision check (see the event ingress). */
  requestFocusCheck(): void;
  /** Start a fresh ingress epoch (vault switch or core respawn). */
  resetIngressEpoch(reason?: string): void;
  /** LIFO teardown of every listener and registration; safe to call twice. */
  dispose(): void;
}
