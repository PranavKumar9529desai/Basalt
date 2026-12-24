import type {
  DocumentAuthority,
  ViewStateRegistry,
  WorkingCopyRegistry,
} from "@workspace/views/contracts";
import type {
  DirectTransport,
  EndpointTables,
} from "@workspace/platform";
import type { EventBus } from "./EventBus";
import type { RecentsModel as RecentsClient } from "./recents";
import type { PluginHostClient } from "./PluginHostClient";
import type { SettingsClient } from "./SettingsClient";
import type { EditorControllersLike } from "./types";
import type { VaultClient } from "./VaultClient";
import type { ViewRegistry } from "./ViewRegistry";

/**
 * The headless hub: one plain object owning events, transport, endpoint
 * tables, and the vault, views, settings and plugins clients (commands
 * live in `@workspace/commands`, not here). It is built by
 * `createApp({ directTransport })` and torn down deterministically by
 * `dispose()`. `workspace` and `keymap` are attachable slots (ADR-0139
 * §2.6): the wiring layer fills them with the imperative Workspace tree
 * and the keymap service; `shared/app` holds no import of either layer.
 */
export interface App {
  readonly events: EventBus;
  readonly recents: RecentsClient;
  /** Direct-port transport every hub client sends through. */
  readonly directTransport: DirectTransport;
  /**
   * Generated endpoint tables bound to `directTransport` — the single
   * typed surface feature code calls (`endpoints.queries.*`, `.bulk.*`,
   * `.hostCommands.*`).
   */
  readonly endpoints: EndpointTables;
  readonly vault: VaultClient;
  readonly views: ViewRegistry;
  /** Canonical document authority for every open document path. */
  readonly documentAuthority: DocumentAuthority;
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
