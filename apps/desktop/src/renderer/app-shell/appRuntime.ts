import { createCommandService, type CommandService } from "@workspace/commands/pure";
import { createCommandDeclarationServices, createKeybindingService, createScopeManager, type KeybindingService, type ScopeManager } from "@workspace/keybindings/pure";
import { createHostDevBridge } from "../shared/dev/hostDevBridge";
import type { HostDevBridge } from "../shared/dev";
import { createNoopHostDevBridge } from "../shared/dev/noopDevBridge";
import { createFileDragService, type FileDragService } from "../shared/file-dnd/fileDragService";
import { createClipboardService, type ClipboardService } from "../shared/services/clipboardService";
import type { ContributionHost } from "../shared/services/ContributionHost";
import { createContributionHost } from "../shared/services/contributionHostInstance";
import { createWasmRuntimeService, type WasmRuntimeService } from "../shared/session/wasmService";
import { DisposableStore } from "@workspace/utils/pure";
import type { HostUpdateController, VaultResetRegistry, VaultRuntime } from "@workspace/app-api";
import { installSettingsAppearanceEffects } from "../features/settings/runtime";
import type { BootResult, FileSortOrder } from "../features/vault";
import { bindBasesHost } from "../features/bases/runtime";
import { bindTaskContext } from "../features/tasks/runtime";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import type { PreviewDeps } from "../features/search";
import type { VendorEscapeRootLoader } from "./vendorViews";
import {
  DragController,
  Workspace,
  type WorkspaceEventSink,
} from "../features/workspace";
import type { EditorViewServices } from "../features/editor/types";

type WorkspacePersistenceController = InstanceType<
  typeof Workspace.PersistenceController
>;
import {
  expectSuccess,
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
import { applyThemeBundlePayload } from "../shared/session/themeSync";
import {
  createHostPresentation,
  type HostPresentation,
} from "../shared/app/hostPresentation";
import { createWorkspaceCommandsPresentation, readWorkspaceSaveState, type WorkspaceCommandsPresentation } from "../shared/commands/workspaceCommandsPresentation";
import { registerAppViews } from "./registrations";
import type { HostServices } from "./hostServices";
import { OverlayHost } from "./overlayHost";
import type { PluginOverlayController } from "./pluginOverlays";
import {
  createRegistryDefaultSnapshot,
  createVaultResetRegistry,
  pruneRestoredLeavesFromTree,
  recentsFromBoot,
  wireVaultSessionFromBoot,
} from "./vaultSessionWiring";
export { pruneRestoredLeavesFromTree } from "./vaultSessionWiring";
import { createViewServices } from "./viewServices";
import {
  bindRuntimePluginState,
  installRuntimeFeatureState,
} from "./featureRuntimeState";

export interface AppRuntime extends AppRuntimeLike, VaultRuntime {
  readonly app: App;
  readonly workspace: Workspace;
  readonly drag: DragController;
  readonly persistence: WorkspacePersistenceController;
  readonly viewServices: EditorViewServices;
  readonly resets: VaultResetRegistry;
  readonly contributions: ContributionHost;
  readonly commands: CommandService;
  readonly keymap: KeybindingService;
  readonly scopeManager: ScopeManager;
  readonly clipboard: ClipboardService;
  readonly fileDrag: FileDragService;
  readonly wasm: WasmRuntimeService<unknown>;
  readonly devBridge: HostDevBridge;
  readonly hostPresentation: HostPresentation;
  readonly workspaceCommands: WorkspaceCommandsPresentation;
  readonly disposables: DisposableStore;
  hydrate(raw: unknown): string;
  runPhaseB(): void;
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
  /** Preferred host-owned service bundle passed by `BasaltHost`. */
  hostServices?: HostServices;
  hostCommands?: CommandService;
  hostKeymap?: KeybindingService;
  hostScopeManager?: ScopeManager;
  hostClipboard?: ClipboardService;
  hostFileDrag?: FileDragService;
  hostDevBridge?: HostDevBridge;
  hostWasm?: WasmRuntimeService<unknown>;
  updates?: HostUpdateController;
  overlayHost?: OverlayHost;
  getEscapeRoot?: VendorEscapeRootLoader;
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
  /** Defer plugin hosts and native overlay wiring until post-paint Phase B. */
  deferPhaseB?: boolean;
  manageQuitListener?: boolean;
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
  const { editorControllers, reset: resetFeatureState } =
    installRuntimeFeatureState(disposables);

  const bundled = options.hostServices;
  const hostPresentation = bundled?.presentation ?? createHostPresentation();
  const activeCommands = bundled?.commands ?? options.hostCommands ?? createCommandService();
  const activeScopeManager = bundled?.scopeManager ?? options.hostScopeManager ?? createScopeManager();
  const activeKeymap = bundled?.keymap ?? options.hostKeymap ?? createKeybindingService({ commands: activeCommands, scopeManager: activeScopeManager });
  const activeFileDrag = bundled?.fileDrag ?? options.hostFileDrag ?? createFileDragService();
  const activeWasm = bundled?.wasm ?? options.hostWasm ?? createWasmRuntimeService();
  const activeDevBridge = bundled?.devBridge ?? options.hostDevBridge ?? (import.meta.env.DEV || (typeof __VITE_BENCH__ !== "undefined" && __VITE_BENCH__) ? createHostDevBridge() : createNoopHostDevBridge());
  const transport = options.directTransport ?? getOrCreateBootTransport();
  const appRef: { current: App | null } = { current: null };
  const activeClipboard = bundled?.clipboard ?? options.hostClipboard ?? createClipboardService({ getEndpoints: () => appRef.current!.endpoints });
  const app = createApp({
    directTransport: transport, endpoints: options.hostEndpoints,
    events: options.hostEvents, settings: options.hostSettings,
    listen: options.listen, initialSettings: options.initialSettings,
    updates: options.updates, editorControllers, hostPresentation,
    commands: activeCommands, keymap: activeKeymap,
    scopeManager: activeScopeManager, clipboard: activeClipboard,
    fileDrag: activeFileDrag, wasm: activeWasm, devBridge: activeDevBridge,
  });
  appRef.current = app;
  if (!bundled) disposables.add(() => hostPresentation.dispose());
  bindRuntimePluginState(app, disposables);

  let workspaceRef: Workspace | null = null;
  let workspaceCommands!: WorkspaceCommandsPresentation;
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
        state: readWorkspaceSaveState(app, workspaceCommands),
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
  workspaceCommands = createWorkspaceCommandsPresentation(() => {
    workspace.requestSaveLayout();
  });
  disposables.add(workspaceCommands);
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

  const activeContributions = createContributionHost({
    commands: createCommandDeclarationServices(activeCommands, activeKeymap),
  });
  disposables.add(() => {
    activeContributions.dispose();
    if (!bundled) {
      if (!options.hostFileDrag) activeFileDrag.dispose();
      if (!options.hostClipboard) activeClipboard.dispose?.();
      if (!options.hostWasm) activeWasm.dispose();
      if (!options.hostKeymap) activeKeymap.dispose();
      if (!options.hostCommands) activeCommands.dispose();
      if (!options.hostDevBridge) activeDevBridge.dispose();
    }
  });

  app.workspace = workspace;
  app.vault.setSessionInfo({
    vaultPath: options.vaultPath ?? null,
    bootReady: Boolean(options.vaultPath),
  });

  const drag = new DragController(workspace);
  disposables.add(hostPresentation.bindSettingsClient(app.settings));
  const ownsOverlayHost = options.overlayHost === undefined;
  const activeOverlayHost = options.overlayHost ?? new OverlayHost(null, { keymap: activeKeymap });
  if (ownsOverlayHost) disposables.add(() => activeOverlayHost.dispose());
  let pluginUi: PluginOverlayController | null = null;
  let phaseBDone = false;
  let disposed = false;
  disposables.add(app.presentation.closedLeaves.track(workspace, app.events));

  const viewServices = createViewServices({
    app,
    workspace,
    commands: activeCommands,
    clipboard: activeClipboard,
    wasm: activeWasm,
    notices: activeOverlayHost.notices,
    hostPresentation,
  });
  disposables.add(() => viewServices.dispose());

  // Bind feature host ports for this vault runtime.
  app.presentation.templates.configurePorts({
    listTemplateNames: () =>
      app.endpoints.queries.list_templates().then(expectSuccess),
    readTemplate: (name) =>
      app.endpoints.queries.read_template({ name }).then(expectSuccess),
  });
  app.presentation.onboarding.configureQueries({
    planObsidianImport: (args) =>
      app.endpoints.queries.plan_obsidian_import(args).then(expectSuccess),
    applyObsidianImport: (args) =>
      app.endpoints.queries.apply_obsidian_import(args).then(expectSuccess),
    dismissObsidianImport: (args) =>
      app.endpoints.queries.dismiss_obsidian_import(args).then(expectSuccess),
  });
  app.presentation.vaultTree.refresh.configureEndpoints(() => app.endpoints);
  app.presentation.bookmarks.configure({
    getVaultPath: () => options.vaultPath ?? null,
    getTransport: () => app.directTransport,
  });
  bindBasesHost({
    endpoints: () => app.endpoints,
    services: viewServices.services,
  });
  bindTaskContext({
    getActivePath: () => getActiveNote()?.path ?? null,
    getQueries: () => ({
      getTaskLine: (args) =>
        app.endpoints.queries.get_task_line(args).then(expectSuccess),
      toggleTask: (args) =>
        app.endpoints.queries.toggle_task(args).then(expectSuccess),
    }),
  });
  disposables.add(() => {
    app.presentation.templates.configurePorts(null);
    app.presentation.onboarding.configureQueries(null);
    app.presentation.vaultTree.refresh.configureEndpoints(null);
  });

  const publishCommunityRoster = () => {
    const plugins = app.plugins;
    hostPresentation.communityRoster.set({
      plugins: [...plugins.plugins],
      isLoading: plugins.isLoading,
      error: plugins.error,
      loadPlugins: async () => {
        await plugins.loadPlugins();
      },
      togglePlugin: async (id, enabled) => {
        await plugins.setEnabled(id, enabled);
      },
    });
  };
  publishCommunityRoster();
  disposables.add(app.plugins.subscribe(publishCommunityRoster));
  disposables.add(() => hostPresentation.communityRoster.set(null));
  disposables.add(installSettingsAppearanceEffects(hostPresentation));

  const getEscapeRoot: VendorEscapeRootLoader =
    options.getEscapeRoot ??
    (() =>
      Promise.reject(
        new Error("Vendor escape root is owned by BasaltHost and was not provided."),
      ));

  disposables.add(
    registerAppViews(app, {
      services: viewServices.services,
      pickerServices: viewServices.pickerServices,
      keymap: activeKeymap,
      contributions: activeContributions,
      getEscapeRoot,
      overlayHost: activeOverlayHost,
      presentation: app.presentation, hostPresentation,
    }),
  );

  let previewDepsBundle: { deps: PreviewDeps; dispose(): void } | null = null;
  let previewDepsPromise: Promise<PreviewDeps> | null = null;
  const getPreviewDeps = (): Promise<PreviewDeps> => {
    if (previewDepsBundle) return Promise.resolve(previewDepsBundle.deps);
    previewDepsPromise ??= import("../shared/hooks/usePreviewDeps").then((mod) => {
      const bundle = mod.createPreviewDeps(viewServices.services);
      if (disposed) {
        bundle.dispose();
        return bundle.deps;
      }
      previewDepsBundle = bundle;
      return bundle.deps;
    });
    return previewDepsPromise;
  };
  disposables.add(() => {
    previewDepsBundle?.dispose();
    previewDepsBundle = null;
    previewDepsPromise = null;
  });
  const runPhaseB = (): void => {
    if (phaseBDone || disposed) return;
    phaseBDone = true;
    void Promise.all([
      import("./bindWorkspaceRibbon"),
      import("./leafHeaderHost"),
      import("./pluginOverlays"),
      import("./nativeOverlays"),
    ]).then(([ribbonMod, leafHeaderMod, pluginMod, overlayMod]) => {
      if (disposed) return;
      disposables.add(ribbonMod.bindWorkspaceRibbon(workspace, app.events, activeCommands));
      disposables.add(new leafHeaderMod.LeafHeaderHost({ app, workspace }));
      const attached = pluginMod.attachVaultPluginHosts({
        app, workspace, contributions: activeContributions,
        overlayHost: activeOverlayHost, keymap: activeKeymap, disposables,
      });
      pluginUi = attached.pluginUi;
      disposables.add(overlayMod.mountNativeOverlays({
        app, services: viewServices.services, overlayHost: activeOverlayHost,
        getPreviewDeps, keymap: activeKeymap, clipboard: activeClipboard,
        vaultPath: options.vaultPath ?? null, hostPresentation,
      }));
    });
  };
  if (options.boot) {
    wireVaultSessionFromBoot(
      app,
      workspace,
      options.boot,
      disposables,
      activeContributions,
      workspaceCommands,
    );
  }

  disposables.add(
    resets.register(() => {
      app.plugins.reset();
      pluginUi?.reset();
      app.presentation.reset();
      workspaceCommands.clearRecents();
      resetFeatureState();
    }),
  );

  const tree = app.presentation.vaultTree;
  const refreshTree = () => {
    void tree.refresh.refresh();
  };
  const resortTreeOnComplete = () => {
    const sortOrder = (app.settings.get("fileSortOrder") ??
      "name-asc") as FileSortOrder;
    if (sortOrder.startsWith("mtime-") || sortOrder.startsWith("ctime-")) {
      void tree.refresh.refresh({ sortOrder, sortOnly: true });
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
      tree.store.getState().applyVaultChanges(batch),
    ),
    app.events.on("vault:changed", pruneRecentsForBatch),
    app.events.on("vault:reset", () => {
      void resets.run();
    }),
    app.events.on("vault:reset", (payload) => {
      if (payload.generation === null || !options.vaultPath) {
        tree.store.getState().reset();
      } else {
        refreshTree();
      }
    }),
    app.events.on("vault:stage", (payload) => {
      if (
        payload.stage === "ready" &&
        options.vaultPath &&
        tree.store.getState().treeIndex.count === 0
      ) {
        void tree.refresh.refresh();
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
    commands: activeCommands,
    keymap: activeKeymap,
    scopeManager: activeScopeManager,
    clipboard: activeClipboard,
    fileDrag: activeFileDrag,
    wasm: activeWasm,
    devBridge: activeDevBridge,
    hostPresentation,
    workspaceCommands,
    disposables,
    vaultPath: options.vaultPath ?? null,
    get events() { return app.events; }, get recents() { return app.recents; },
    get directTransport() { return app.directTransport; }, get endpoints() { return app.endpoints; },
    get vault() { return app.vault; }, get views() { return app.views; },
    get documentAuthority() { return app.documentAuthority; }, get viewStates() { return app.viewStates; },
    get settings() { return app.settings; }, get plugins() { return app.plugins; },
    get editorControllers() { return app.editorControllers; },
    requestFocusCheck: () => app.requestFocusCheck(),
    resetIngressEpoch: (reason) => app.resetIngressEpoch(reason),
    hydrate(raw: unknown): string {
      hydrating = true;
      try {
        const lastKnownGood = options.boot?.workspace_recovery ?? undefined;
        const result = Workspace.hydrateWorkspaceSnapshot(raw, {
          vaultPath: options.vaultPath ?? undefined,
          ...(lastKnownGood !== undefined ? { lastKnownGood } : {}),
          createDefault: () => createRegistryDefaultSnapshot(app),
        });
        app.recents.setRecents(
          recentsFromBoot(raw, {
            vaultPath: options.vaultPath ?? undefined,
            lastKnownGood,
          }),
        );
        if (options.vaultPath) {
          app.recents.normalizePathsForVault(options.vaultPath);
        }
        workspace.hydrate(result.snapshot);
        pruneRestoredLeavesFromTree(
          workspace,
          app.presentation.vaultTree.store.getState().treeIndex,
        );
        const activeNote = workspace.getActiveNote();
        if (activeNote?.path) app.recents.pushRecent(activeNote.path);
        return result.source;
      } finally {
        hydrating = false;
      }
    },
    runPhaseB,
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
      activeDevBridge.clearAppRuntime(runtime);
    },
  };

  if (typeof window !== "undefined") {
    disposables.addEventListener(window, "beforeunload", flushOnPageExit);
    disposables.addEventListener(window, "pagehide", flushOnPageExit);
    activeDevBridge.setAppRuntime(runtime);
  }

  setAppRuntime(runtime);
  stopEditorContextSync = startEditorContextSync();
  if (!options.deferPhaseB) runPhaseB();
  return runtime;
}

export function getRegisteredAppRuntime(): AppRuntime | null {
  return getAppRuntime() as AppRuntime | null;
}
