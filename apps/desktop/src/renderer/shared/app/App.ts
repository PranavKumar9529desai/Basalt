import type { ViewStateRegistry, WorkingCopyRegistry } from "@workspace/views";
import type { EventBus } from "./EventBus";
import type { MetadataClient } from "./MetadataClient";
import type { PluginHostClient } from "./PluginHostClient";
import type { SettingsClient } from "./SettingsClient";
import type { DirectTransport } from "@workspace/platform";
import type { EditorControllersLike } from "./types";
import type { VaultClient } from "./VaultClient";
import type { ViewRegistry } from "./ViewRegistry";

/**
 * The headless hub: one plain object owning events, transport, vault and
 * metadata clients, views, settings and plugins (commands live in
 * `@workspace/commands`, not here). It is built by
 * `createApp({ directTransport })` and torn down deterministically by `dispose()`.
 * `workspace` and `keymap` are attachable slots (ADR-0139 §2.6): the
 * wiring layer fills them with the imperative Workspace tree and the
 * keymap service; `shared/app` holds no import of either layer.
 */
export interface App {
  readonly events: EventBus;
  /** Direct-port transport every hub client sends through. */
  readonly directTransport: DirectTransport;
  readonly vault: VaultClient;
  readonly metadata: MetadataClient;
  readonly views: ViewRegistry;
  readonly workingCopies: WorkingCopyRegistry;
  readonly viewStates: ViewStateRegistry;
  readonly settings: SettingsClient;
  readonly plugins: PluginHostClient;
  /** Imperative Workspace tree, attached by the wiring layer when present. */
  readonly workspace?: unknown;
  /** Keymap service, attached by the wiring layer when present. */
  readonly keymap?: unknown;
  /** Editor controller registry, attached by the wiring layer when present. */
  readonly editorControllers?: EditorControllersLike;
  /** Run the coalesced focus revision check (see the event ingress). */
  requestFocusCheck(): void;
  /** Start a fresh ingress epoch (vault switch or core respawn). */
  resetIngressEpoch(reason?: string): void;
  /** LIFO teardown of every listener and registration; safe to call twice. */
  dispose(): void;
}
