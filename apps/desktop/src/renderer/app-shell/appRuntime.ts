import {
  getPinnedCommands,
  getRecentCommands,
  type CommandService,
} from "@workspace/commands/pure";
import {
  createCommandContributionHost,
  createCommandDeclarationServices,
  keybindingService,
  type CommandContributionHost,
  type KeybindingService,
} from "@workspace/keybindings/pure";
import type { HostDevBridge } from "../shared/dev";
import type { ClipboardService } from "../shared/services/clipboardService";
import type { WasmRuntimeService } from "../shared/session/wasmService";
import { DisposableStore } from "@workspace/utils/pure";
import type { VaultResetRegistry, VaultRuntime } from "@workspace/app-api";
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../features/editor";
import { useTemplateRecentsStore } from "../features/templates";
import { bindSettingsClient } from "../features/settings";
import {
  refreshVaultTree,
  useVaultTreeStore,
  type BootResult,
  type FileSortOrder,
} from "../features/vault";
import { bindPluginHostClient } from "../features/plugins";
import {
  DragController,
  Workspace,
  type WorkspaceEventSink,
} from "../features/workspace";
import {
  getPickerServices,
  getViewServices,
  installPickerServices,
  installViewServices,
  type ViewServices,
} from "@workspace/views/contracts";

type WorkspacePersistenceController = InstanceType<
  typeof Workspace.PersistenceController
>;
type WorkspaceSaveState = Parameters<
  typeof Workspace.saveWorkspaceSnapshot
>[0]["state"];
import {
  listen as platformListen,
  type EndpointTables,
} from "@workspace/platform";
import {
  createApp,
  createWorkspaceEventSink,
  type App,
  type EventBus,
  type SettingsClient,
} from "../shared/app";
import { getOrCreateBootTransport } from "../shared/session/bootTransport";
import type { IngressListen } from "../shared/app/eventIngress";
import {
  clearAppRuntime,
  getAppRuntime,
  setAppRuntime,
  type AppRuntimeFlushOutcome,
  type AppRuntimeLike,
} from "../shared/actions/appRuntimeRef";
import { flushBeforeQuit } from "../shared/actions/quitFlush";
import { startEditorContextSync } from "../shared/actions/activeEditor";
import { pruneLeafHistories } from "../shared/actions/workspaceLeaves";
import { bindWorkspaceRibbon } from "./bindWorkspaceRibbon";
import { trackClosedLeaves } from "../shared/actions/closedLeaves";
import { startPluginBridge } from "../shared/session/pluginBridge";
import { startPluginExtensionSync } from "../shared/session/pluginExtensionSync";
import { applyThemeBundlePayload } from "../shared/session/themeSync";
import { registerAppViews } from "./appViews";
import {
  createRegistryDefaultSnapshot,
  createVaultResetRegistry,
  pruneRestoredLeavesFromTree,
  recentsFromBoot,
  resetVaultScopedStores,
  wireVaultSessionFromBoot,
} from "./vaultSessionWiring";
export { pruneRestoredLeavesFromTree } from "./vaultSessionWiring";
import { createViewServices } from "./viewServices";

export interface AppRuntime extends AppRuntimeLike, VaultRuntime {
  readonly app: App;
  readonly workspace: Workspace;
  readonly drag: DragController;
  readonly persistence: WorkspacePersistenceController;
  readonly viewServices: ViewServices;
  readonly resets: VaultResetRegistry;
  readonly contributions: CommandContributionHost;
  readonly disposables: DisposableStore;
  hydrate(raw: unknown): string;
  flush(options?: {
    forceHarvest?: boolean;
  }): Promise<AppRuntimeFlushOutcome>;
}

export interface CreateAppRuntimeOptions {
  vaultPath?: string | null;
  directTransport?: App["directTransport"];
  hostEndpoints?: EndpointTables;
  hostEvents?: EventBus;
  hostSettings?: SettingsClient;
  hostCommands?: CommandService;
  hostKeymap?: KeybindingService;
  hostClipboard?: ClipboardService;
  hostDevBridge?: HostDevBridge;
  hostWasm?: WasmRuntimeService<unknown>;
  listen?: IngressListen;
  initialSettings?: Record<string, unknown>;
  /**
   * Optional boot payload used to seed vault-lifetime session state
   * (template recents, pinned/recent commands, open folders, theme bundle,
   * shell commands, and sort-order reactions) inside this runtime's disposal
   * scope instead of the retired `bootstrapSession` split lifecycle.
   */
  boot?: BootResult;
  /**
   * Whether this runtime installs its own `app://request-close` listener.
   * Defaults to `true` for standalone runtimes; `BasaltHost` passes `false`
   * because the host owns the single quit barrier across splash and active.
   */
  manageQuitListener?: boolean;
}

/**
 * Live state the persistence feature cannot read itself: pinned commands,
 * expanded folders, and recents. The runtime injects it into the save payload.
 */
function readWorkspaceSaveState(app: App): WorkspaceSaveState {
  return {
    pinnedCommands: getPinnedCommands(),
    commandRecents: getRecentCommands(),
    // Live open folders are authoritative: the snapshot's vaultTree slice is
    // the hydrated value and goes stale the moment the user folds a folder.
    treeExpandedFolders: useVaultTreeStore.getState().openFolders,
    recentFiles: app.recents.paths,
    recentTemplates: useTemplateRecentsStore.getState().recentTemplates,
  };
}

/**
 * Build the live vault runtime: headless `App` hub, imperative `Workspace`,
 * pointer `DragController`, reset registry, and the debounced persistence
 * controller. Creating a runtime disposes any previously registered one
 * (vault switch) and registers it for command/agent-tool readers.
 */
export function createAppRuntime(
  options: CreateAppRuntimeOptions = {},
): AppRuntime {
  const previous = getAppRuntime();
  if (previous) previous.dispose();

  const disposables = new DisposableStore();
  const resets = createVaultResetRegistry();
  disposables.add(() => resets.clear());

  const editorControllers = new EditorControllerRegistry();
  installEditorControllerRegistry(editorControllers);
  disposables.add(() => {
    installEditorControllerRegistry(null);
    editorControllers.clear();
  });

  const app = createApp({
    directTransport: options.directTransport ?? getOrCreateBootTransport(),
    endpoints: options.hostEndpoints,
    events: options.hostEvents,
    settings: options.hostSettings,
    listen: options.listen,
    initialSettings: options.initialSettings,
    editorControllers,
  });
  disposables.add(bindPluginHostClient(app.plugins));

  let workspaceRef: Workspace | null = null;
  const persistence = new Workspace.PersistenceController({
    capture: () => {
      if (!workspaceRef)
        throw new Error("[appRuntime] capture before workspace");
      return workspaceRef.serialize();
    },
    write: async (snapshot, { immediate }) => {
      if (!workspaceRef) return;
      await Workspace.saveWorkspaceSnapshot({
        transport: app.directTransport,
        workspace: workspaceRef,
        snapshot,
        immediate,
        state: readWorkspaceSaveState(app),
        viewStates: app.viewStates,
      });
    },
  });

  const workspace = new Workspace({
    views: app.views,
    persistence,
    events: createWorkspaceEventSink(app.events) satisfies WorkspaceEventSink,
    onBeforeCloseLeaf: (leaf) => {
      const path = typeof leaf.state.path === "string" ? leaf.state.path : "";
      if (!path) return;
      const harvested = app.viewStates.harvestToPath(leaf.id, path);
      if (harvested !== undefined) {
        leaf.state = { ...leaf.state, viewState: harvested };
      }
    },
  });
  workspaceRef = workspace;
  let hydrating = false;
  disposables.add(
    app.recents.subscribe(() => {
      if (!hydrating && workspace.layoutReady) workspace.requestSaveLayout();
    }),
  );
  disposables.add(
    app.events.on("workspace:active-leaf-changed", ({ previousLeafId }) => {
      if (!previousLeafId) return;
      const previous = workspace.getLeafById(previousLeafId);
      const path =
        previous && typeof previous.state.path === "string"
          ? previous.state.path
          : "";
      if (!path) return;
      app.viewStates.harvestToPath(previousLeafId, path);
    }),
  );
  disposables.add(
    app.events.on("workspace:active-note-changed", () => {
      const note = workspace.getActiveNote();
      if (!note?.path) return;
      app.recents.pushRecent(note.path);
    }),
  );

  const activeKeymap = options.hostKeymap ?? keybindingService;
  const activeContributions = options.hostCommands
    ? createCommandContributionHost({
        services: createCommandDeclarationServices(
          options.hostCommands,
          activeKeymap,
        ),
      })
    : createCommandContributionHost();
  disposables.add(() => activeContributions.dispose());

  (app as { workspace?: unknown }).workspace = workspace;
  (app as { keymap?: unknown }).keymap = activeKeymap;
  app.vault.setSessionInfo({
    vaultPath: options.vaultPath ?? null,
    bootReady: Boolean(options.vaultPath),
  });

  disposables.add(registerAppViews(app));
  disposables.add(bindWorkspaceRibbon(workspace, app.events));
  const drag = new DragController(workspace);
  disposables.add(bindSettingsClient(app.settings));
  disposables.add(
    startPluginExtensionSync(app.views, async (extensions) => {
      const outcome = await app.directTransport.send(
        "set_plugin_leaf_extensions",
        { extensions },
      );
      if (!outcome.ok) throw new Error(outcome.error.message);
    }),
  );
  disposables.add(startPluginBridge(app));
  disposables.add(trackClosedLeaves(workspace, app.events));

  const viewServices = createViewServices({
    app,
    workspace,
    vaultPath: options.vaultPath ?? null,
    commands: options.hostCommands,
    clipboard: options.hostClipboard,
    wasm: options.hostWasm,
  });
  installViewServices(viewServices.services);
  installPickerServices(viewServices.pickerServices);
  disposables.add(() => {
    viewServices.dispose();
    if (getViewServices() === viewServices.services) {
      installViewServices(null);
    }
    if (getPickerServices() === viewServices.pickerServices) {
      installPickerServices(null);
    }
  });

  if (options.boot) {
    wireVaultSessionFromBoot(app, workspace, options.boot, disposables);
  }

  disposables.add(
    resets.register(() => resetVaultScopedStores(() => app.plugins.reset())),
  );

  const refreshTree = () => {
    void refreshVaultTree();
  };
  const resortTreeOnComplete = () => {
    const sortOrder = (app.settings.get("fileSortOrder") ??
      "name-asc") as FileSortOrder;
    if (sortOrder.startsWith("mtime-") || sortOrder.startsWith("ctime-")) {
      void refreshVaultTree({ sortOrder, sortOnly: true });
    }
  };
  const pruneRecentsForBatch = (batch: {
    changes: readonly { kind: string; path: string; oldPath?: string | null }[];
  }) => {
    const removed = new Set<string>();
    for (const change of batch.changes) {
      if (change.kind === "removed") removed.add(change.path);
      if (change.oldPath && change.oldPath !== change.path) {
        removed.add(change.oldPath);
        app.viewStates.rekey(change.oldPath, change.path);
      }
    }
    if (removed.size === 0) return;
    const paths = app.recents.paths;
    for (const path of paths) {
      if (removed.has(path)) app.recents.removeRecent(path);
    }
    pruneLeafHistories(workspace, [...removed]);
  };
  for (const off of [
    app.events.on("vault:changed", (batch) =>
      useVaultTreeStore.getState().applyVaultChanges(batch),
    ),
    app.events.on("vault:changed", pruneRecentsForBatch),
    app.events.on("vault:reset", () => {
      void resets.run();
    }),
    app.events.on("vault:reset", (payload) => {
      if (payload.generation === null || !options.vaultPath) {
        useVaultTreeStore.getState().reset();
      } else {
        refreshTree();
      }
    }),
    app.events.on("vault:stage", (payload) => {
      if (
        payload.stage === "ready" &&
        options.vaultPath &&
        useVaultTreeStore.getState().treeNodes.length === 0
      ) {
        void refreshVaultTree();
      }
    }),
    app.events.on("vault:revalidated", refreshTree),
    app.events.on("vault:indexing-complete", refreshTree),
    app.events.on("vault:indexing-complete", resortTreeOnComplete),
    app.events.on("theme:bundle-updated", applyThemeBundlePayload),
  ]) {
    disposables.add(off);
  }
  if (options.manageQuitListener !== false) {
    disposables.add(
      (options.listen ?? platformListen)<void>("app://request-close", () => {
        void flushBeforeQuit();
      }),
    );
  }

  let disposed = false;
  let stopEditorContextSync: (() => void) | null = null;
  const flushOnPageExit = () => {
    void persistence.flush({ forceHarvest: true });
  };

  const runtime: AppRuntime = {
    app,
    workspace,
    drag,
    persistence,
    viewServices: viewServices.services,
    resets,
    contributions: activeContributions,
    disposables,
    vaultPath: options.vaultPath ?? null,
    get events() {
      return app.events;
    },
    get recents() {
      return app.recents;
    },
    get directTransport() {
      return app.directTransport;
    },
    get endpoints() {
      return app.endpoints;
    },
    get vault() {
      return app.vault;
    },
    get views() {
      return app.views;
    },
    get documentAuthority() {
      return app.documentAuthority;
    },
    get viewStates() {
      return app.viewStates;
    },
    get settings() {
      return app.settings;
    },
    get plugins() {
      return app.plugins;
    },
    get keymap() {
      return app.keymap;
    },
    get editorControllers() {
      return app.editorControllers;
    },
    requestFocusCheck: () => app.requestFocusCheck(),
    resetIngressEpoch: (reason) => app.resetIngressEpoch(reason),
    hydrate(raw: unknown): string {
      hydrating = true;
      try {
        const result = Workspace.hydrateWorkspaceSnapshot(raw, {
          vaultPath: options.vaultPath ?? undefined,
          createDefault: () => createRegistryDefaultSnapshot(app),
        });
        app.recents.setRecents(recentsFromBoot(raw));
        if (options.vaultPath) {
          app.recents.normalizePathsForVault(options.vaultPath);
        }
        workspace.hydrate(result.snapshot);
        pruneRestoredLeavesFromTree(workspace);
        const activeNote = workspace.getActiveNote();
        if (activeNote?.path) app.recents.pushRecent(activeNote.path);
        return result.source;
      } finally {
        hydrating = false;
      }
    },
    async flush(
      flushOptions?: { forceHarvest?: boolean },
    ): Promise<AppRuntimeFlushOutcome> {
      return persistence.flush(flushOptions);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      disposables.dispose();
      stopEditorContextSync?.();
      drag.dispose();
      workspace.dispose();
      persistence.dispose();
      app.dispose();
      clearAppRuntime(runtime);
      if (options.hostDevBridge) {
        options.hostDevBridge.clearAppRuntime(runtime);
      } else if (typeof window !== "undefined") {
        const host = window as unknown as Record<string, unknown>;
        if (host.__basaltAppRuntime === runtime) delete host.__basaltAppRuntime;
      }
    },
  };

  if (typeof window !== "undefined") {
    disposables.addEventListener(window, "beforeunload", flushOnPageExit);
    disposables.addEventListener(window, "pagehide", flushOnPageExit);
    if (options.hostDevBridge) {
      options.hostDevBridge.setAppRuntime(runtime);
    } else {
      (window as unknown as Record<string, unknown>).__basaltAppRuntime = runtime;
    }
  }

  setAppRuntime(runtime);
  stopEditorContextSync = startEditorContextSync();
  return runtime;
}

export function getRegisteredAppRuntime(): AppRuntime | null {
  return getAppRuntime() as AppRuntime | null;
}
