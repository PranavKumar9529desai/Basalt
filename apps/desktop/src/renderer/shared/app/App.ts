import type { ViewStateRegistry, WorkingCopyRegistry } from "@workspace/views";
import type { CommandService } from "./CommandService";
import type { EventBus } from "./EventBus";
import type { MetadataClient } from "./MetadataClient";
import type { PluginHostClient } from "./PluginHostClient";
import type { SettingsClient } from "./SettingsClient";
import type { DirectTransport } from "@workspace/platform";
import type { CoreTransport } from "./transport";
import type { VaultClient } from "./VaultClient";
import type { ViewRegistry } from "./ViewRegistry";

/**
 * The headless hub: one plain object owning events, transport, vault and
 * metadata clients, views, commands, settings and plugins. It is built by
 * `createApp({ transport })` and torn down deterministically by `dispose()`.
 * `workspace` and `keymap` are attachable slots (ADR-0139 §2.6): the
 * wiring layer fills them with the imperative Workspace tree and the
 * keymap service; `shared/app` holds no import of either layer.
 */
export interface App {
  readonly events: EventBus;
  readonly transport: CoreTransport;
  /** Direct-port transport the hub clients (vault/metadata/plugins) use. */
  readonly directTransport: DirectTransport;
  readonly vault: VaultClient;
  readonly metadata: MetadataClient;
  readonly views: ViewRegistry;
  readonly workingCopies: WorkingCopyRegistry;
  readonly viewStates: ViewStateRegistry;
  readonly commands: CommandService;
  readonly settings: SettingsClient;
  readonly plugins: PluginHostClient;
  /** Imperative Workspace tree, attached by the wiring layer when present. */
  readonly workspace?: unknown;
  /** Keymap service, attached by the wiring layer when present. */
  readonly keymap?: unknown;
  /** Editor controller registry, attached by the wiring layer when present. */
  readonly editorControllers?: unknown;
  /** Run the coalesced focus revision check (see the event ingress). */
  requestFocusCheck(): void;
  /** Start a fresh ingress epoch (vault switch or core respawn). */
  resetIngressEpoch(reason?: string): void;
  /** LIFO teardown of every listener and registration; safe to call twice. */
  dispose(): void;
}
