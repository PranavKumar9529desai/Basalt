import { DisposableStore } from "@workspace/utils";
import { ViewStateRegistry, WorkingCopyRegistry } from "@workspace/views";
import type { App } from "./App";
import { CommandService } from "./CommandService";
import { EventBus } from "./EventBus";
import { createEventIngress } from "./eventIngress";
import { MetadataClient } from "./MetadataClient";
import { PluginHostClient } from "./PluginHostClient";
import { SettingsClient } from "./SettingsClient";
import { getDirectTransport, type DirectTransport } from "@workspace/platform";
import type { CoreTransport } from "./transport";
import type { FocusTargetLike } from "./types";
import { VaultClient } from "./VaultClient";
import { ViewRegistry } from "./ViewRegistry";

export interface CreateAppOptions {
  transport: CoreTransport;
  /**
   * Direct-port transport for the hub clients (vault, metadata, plugins).
   * Defaults to the process-wide hub singleton; tests inject a fake.
   */
  directTransport?: DirectTransport;
  /** Defaults to the global `window` when present; pass `null` to disable. */
  focusTarget?: FocusTargetLike | null;
  /** Defaults to the global `document` when present; pass `null` to disable. */
  visibilityTarget?: FocusTargetLike | null;
  /** Focus-check scheduler; defaults to `queueMicrotask`. */
  schedule?: (callback: () => void) => void;
  /** Settings seeded from the boot result. */
  initialSettings?: Record<string, unknown>;
  /** Imperative Workspace tree slot, filled by the wiring layer. */
  workspace?: unknown;
  /** Keymap service slot, filled by the wiring layer. */
  keymap?: unknown;
  /** Editor controller registry slot, filled by the wiring layer. */
  editorControllers?: unknown;
}

function defaultFocusTarget(): FocusTargetLike | null {
  return typeof window !== "undefined"
    ? (window as unknown as FocusTargetLike)
    : null;
}

function defaultVisibilityTarget(): FocusTargetLike | null {
  return typeof document !== "undefined"
    ? (document as unknown as FocusTargetLike)
    : null;
}

/**
 * Build the headless `App` hub around an injected transport. Every listener
 * the hub installs lives on one DisposableStore, so `dispose()` leaves zero
 * subscriptions behind on the transport, the bus, or the DOM targets.
 */
export function createApp(options: CreateAppOptions): App {
  const store = new DisposableStore();
  const events = new EventBus();
  const views = new ViewRegistry();
  const workingCopies = new WorkingCopyRegistry();
  const viewStates = new ViewStateRegistry();
  const commands = new CommandService();

  store.add(() => views.dispose());
  store.add(() => workingCopies.clear());
  store.add(() => viewStates.clear());
  store.add(() => commands.dispose());

  const ingress = createEventIngress({
    transport: options.transport,
    events,
    store,
    focusTarget:
      options.focusTarget === undefined
        ? defaultFocusTarget()
        : options.focusTarget,
    visibilityTarget:
      options.visibilityTarget === undefined
        ? defaultVisibilityTarget()
        : options.visibilityTarget,
    schedule: options.schedule,
  });

  const directTransport = options.directTransport ?? getDirectTransport();
  const vault = new VaultClient(directTransport, events);
  store.add(() => vault.dispose());

  const plugins = new PluginHostClient(directTransport, events);
  store.add(() => plugins.dispose());

  let disposed = false;

  return {
    events,
    transport: options.transport,
    directTransport,
    vault,
    workspace: options.workspace,
    keymap: options.keymap,
    editorControllers: options.editorControllers,
    metadata: new MetadataClient(directTransport),
    views,
    workingCopies,
    viewStates,
    commands,
    settings: new SettingsClient(
      options.transport,
      events,
      options.initialSettings,
    ),
    plugins,
    requestFocusCheck: () => ingress.requestFocusCheck(),
    resetIngressEpoch: (reason) => ingress.resetEpoch(reason),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      store.dispose();
      events.clear();
    },
  };
}
