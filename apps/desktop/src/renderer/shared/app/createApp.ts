import { DisposableStore } from "@workspace/utils/pure";
import {
  DocumentAuthority,
  ViewStateRegistry,
  type HostUpdateController,
} from "@workspace/app-api";
import type { App } from "./App";
import { EventBus } from "./EventBus";
import { GraphClient } from "./GraphClient";
import { RecentsModel } from "./recents";
import { createEventIngress } from "./eventIngress";
import { PluginHostClient } from "./PluginHostClient";
import { SearchClient } from "./SearchClient";
import { SettingsClient } from "./SettingsClient";
import { TagRecordsClient } from "./TagRecordsClient";
import {
  createEndpointTables,
  type DirectTransport,
} from "@workspace/platform";
import type { IngressListen } from "./eventIngress";
import type { EditorControllersLike, FocusTargetLike } from "./types";
import { VaultClient } from "./VaultClient";
import { ViewRegistry } from "./ViewRegistry";
import { createVaultPresentation, type VaultPresentation } from "./vaultPresentation";
import type { HostPresentation } from "./hostPresentation";

export interface CreateAppOptions {
  /**
   * Direct-port transport for every hub client and for the generated
   * endpoint tables (`app.endpoints`). Entry passes the one browser
   * transport; tests inject a fake.
   */
  directTransport: DirectTransport;
  /** Optional host-owned endpoint tables sharing `directTransport`. */
  endpoints?: ReturnType<typeof createEndpointTables>;
  /** Optional host-owned event bus shared across vault switches. */
  events?: EventBus;
  /** Optional host-owned settings client shared across vault switches. */
  settings?: SettingsClient;
  /** Transport-event listener for ingress; defaults to the platform bridge. */
  listen?: IngressListen;
  /** Defaults to the global `window` when present; pass `null` to disable. */
  focusTarget?: FocusTargetLike | null;
  /** Defaults to the global `document` when present; pass `null` to disable. */
  visibilityTarget?: FocusTargetLike | null;
  /** Focus-check scheduler; defaults to `queueMicrotask`. */
  schedule?: (callback: () => void) => void;
  /** Settings seeded from the boot result (when `settings` is not injected). */
  initialSettings?: Record<string, unknown>;
  /** Imperative Workspace tree slot, filled by the wiring layer. */
  workspace?: unknown;
  /** Host-owned command service slot, filled by the wiring layer. */
  commands?: unknown;
  /** Host-owned keymap service slot, filled by the wiring layer. */
  keymap?: unknown;
  /** Host-owned scope manager slot, filled by the wiring layer. */
  scopeManager?: unknown;
  /** Host-owned clipboard service slot, filled by the wiring layer. */
  clipboard?: unknown;
  /** Host-owned file-drag service slot, filled by the wiring layer. */
  fileDrag?: unknown;
  /** Host-owned WASM runtime slot, filled by the wiring layer. */
  wasm?: unknown;
  /** Host-owned dev bridge slot, filled by the wiring layer. */
  devBridge?: unknown;
  /** Host-lifetime update controller exposed to vault views. */
  updates?: HostUpdateController;
  /** Editor controller registry slot, filled by the wiring layer. */
  editorControllers?: EditorControllersLike;
  /** Optional vault-lifetime presentation bundle (defaults to a fresh one). */
  presentation?: VaultPresentation;
  /** Optional host-lifetime presentation bundle owned by BasaltHost. */
  hostPresentation?: HostPresentation;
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
 * When `events` is injected by `BasaltHost`, host listeners survive disposal.
 */
export function createApp(options: CreateAppOptions): App {
  const store = new DisposableStore();
  const ownsEvents = options.events === undefined;
  const events = options.events ?? new EventBus();
  const recents = new RecentsModel();
  const views = new ViewRegistry();
  const documentAuthority = new DocumentAuthority();
  const viewStates = new ViewStateRegistry();
  const presentation = options.presentation ?? createVaultPresentation();

  store.add(() => views.dispose());
  store.add(() => documentAuthority.dispose());
  store.add(() => viewStates.clear());
  store.add(() => presentation.dispose());

  const directTransport = options.directTransport;
  const endpoints = options.endpoints ?? createEndpointTables(directTransport);
  const vault = new VaultClient(endpoints, events);
  store.add(() => vault.dispose());

  const ingress = createEventIngress({
    transport: directTransport,
    getRevision: () => vault.getRevision(),
    listen: options.listen,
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

  const plugins = new PluginHostClient(directTransport, events);
  store.add(() => plugins.dispose());
  presentation.plugins.configureResolver((promptId, value) =>
    plugins.promptResult
      ? plugins.promptResult(promptId, value)
      : Promise.reject(new Error("Plugin host client cannot resolve prompts.")),
  );

  const search = new SearchClient(directTransport, events);
  store.add(() => search.dispose());

  const tagRecords = new TagRecordsClient(endpoints);
  store.add(() => tagRecords.dispose());

  const graphSessions = new GraphClient(endpoints, events);
  store.add(() => graphSessions.dispose());

  const settings =
    options.settings ??
    new SettingsClient(directTransport, events, options.initialSettings);

  let disposed = false;

  return {
    events,
    recents,
    directTransport,
    endpoints,
    vault,
    workspace: options.workspace,
    commands: options.commands,
    keymap: options.keymap,
    scopeManager: options.scopeManager,
    clipboard: options.clipboard,
    fileDrag: options.fileDrag,
    wasm: options.wasm,
    devBridge: options.devBridge,
    updates: options.updates,
    editorControllers: options.editorControllers,
    views,
    documentAuthority,
    viewStates,
    settings,
    plugins,
    graphSessions,
    search,
    tagRecords,
    presentation,
    hostPresentation: options.hostPresentation,
    requestFocusCheck: () => ingress.requestFocusCheck(),
    resetIngressEpoch: (reason) => ingress.resetIngressEpoch(reason),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      store.dispose();
      if (ownsEvents) events.clear();
    },
  };
}
