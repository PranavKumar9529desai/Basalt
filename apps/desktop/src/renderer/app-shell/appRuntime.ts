import {
  clearRecentCommands,
  getPinnedCommands,
  getRecentCommands,
} from "@workspace/commands";
import { keybindingService } from "@workspace/keybindings";
import { DisposableStore } from "@workspace/utils";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining frontmatter module only; the editor barrel would pull the full leaf graph into the boot runtime
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): instantiate the editor controller registry without pulling the full editor barrel into boot
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../features/editor/lib/registry";
import {
  useTemplatePickerStore,
  useTemplateRecentsStore,
} from "../features/templates";
import { bindSettingsClient } from "../features/settings";
import { useOnboardingStore } from "../features/onboarding";
import {
  refreshVaultTree,
  useVaultExplorerStore,
  useVaultTreeStore,
  type FileSortOrder,
} from "../features/vault";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining search store only; the barrel re-exports dock components outside the boot graph
import { useSearchStore } from "../features/search/store";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining bookmarks store only; the barrel re-exports dock components outside the boot graph
import { useBookmarksStore } from "../features/bookmarks/store";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts outside the boot graph
import { bindPluginHostClient } from "../features/plugins/lib/pluginClientRef";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins store only; the barrel re-exports dialogs and hosts outside the boot graph
import { usePluginsStore } from "../features/plugins/store";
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
} from "@workspace/views";
// oxlint-disable basalt/no-deep-feature-imports -- persistence internals stay out of the narrow workspace barrel; the persistence barrel is the permanent public seam here
import {
  WorkspacePersistenceController,
  createDefaultWorkspaceSnapshot,
  hydrateWorkspaceSnapshot,
  saveWorkspaceSnapshot,
  type SerializedSidedock,
  type SerializedWorkspaceTabs,
  type WorkspaceSaveState,
  type WorkspaceSnapshotV4,
} from "../features/workspace/persistence";
import "../features/workspace/styles/workspace.css";
import "../features/workspace/dnd/dnd.css";
// oxlint-enable basalt/no-deep-feature-imports
import { listen as platformListen } from "@workspace/platform";
import { createApp, createWorkspaceEventSink, type App } from "../shared/app";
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
import {
  pruneLeafHistories,
  pruneLeavesMissingFromTree,
} from "../shared/actions/workspaceLeaves";
import { bindWorkspaceRibbon } from "./bindWorkspaceRibbon";
import { trackClosedLeaves } from "../shared/actions/closedLeaves";
import { startPluginBridge } from "../shared/session/pluginBridge";
import { startPluginExtensionSync } from "../shared/session/pluginExtensionSync";
import { applyThemeBundlePayload } from "../shared/session/themeSync";
import { registerAppViews } from "./appViews";
import { createViewServices, type ViewServicesBundle } from "./viewServices";

export interface AppRuntime extends AppRuntimeLike {
  readonly app: App;
  readonly workspace: Workspace;
  readonly drag: DragController;
  readonly persistence: WorkspacePersistenceController;
  readonly viewServices: ViewServices;
  hydrate(raw: unknown): string;
  flush(options?: {
    forceHarvest?: boolean;
  }): Promise<AppRuntimeFlushOutcome>;
}

export interface CreateAppRuntimeOptions {
  vaultPath?: string | null;
  directTransport?: App["directTransport"];
  listen?: IngressListen;
  initialSettings?: Record<string, unknown>;
  invalidateRoute?: () => Promise<void> | void;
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
    recentFiles: app.recents.getPaths(),
    recentTemplates: useTemplateRecentsStore.getState().recentTemplates,
  };
}

/**
 * Drop vault-scoped UI/query state on `vault:reset`. Runs from the runtime
 * handler, so the reset lands with docks closed and no dock component
 * mounted. The plugin registry snapshot clears first; the bridge projects
 * the cleared snapshot into the plugins store, then the store reset drops
 * its ephemeral notices and dialogs.
 */
function resetVaultScopedStores(resetPlugins: () => void): void {
  resetPlugins();
  useVaultExplorerStore.getState().reset();
  useSearchStore.getState().reset();
  useTemplateRecentsStore.getState().reset();
  useTemplatePickerStore.getState().reset();
  clearRecentCommands();
  useOnboardingStore.getState().reset();
  useBookmarksStore.getState().reset();
  usePluginsStore.getState().reset();
}

function recentsFromBoot(raw: unknown): string[] {
  if (!raw || typeof raw !== "object" || !("recentFiles" in raw)) return [];
  const recentFiles = (raw as { recentFiles?: unknown }).recentFiles;
  return Array.isArray(recentFiles)
    ? recentFiles.filter((path): path is string => typeof path === "string")
    : [];
}

/**
 * Drop hydraulically restored leaves naming paths the boot tree does not
 * have (notes deleted or moved while the app was closed). The tree seed is
 * authoritative when present; an empty tree skips the prune entirely.
 */
function pruneRestoredLeaves(workspace: Workspace): void {
  const nodes = useVaultTreeStore.getState().treeNodes;
  if (nodes.length === 0) return;
  const validPaths = new Set(
    nodes.map((node) =>
      node.kind === "folder" ? `folder://${node.path}` : node.path,
    ),
  );
  validPaths.add("folder://");
  pruneLeavesMissingFromTree(workspace, validPaths);
}

const DEFAULT_LEFT_DOCK_VIEWS = ["file-explorer", "search", "bookmarks"];
const DEFAULT_RIGHT_DOCK_VIEWS = [
  "backlinks",
  "outgoing-links",
  "outline",
  "tags",
];

function defaultDockTabs(
  side: "left" | "right",
  types: readonly string[],
  hasView: (type: string) => boolean,
): SerializedWorkspaceTabs | null {
  const children = types
    .filter((type) => hasView(type))
    .map((type) => ({
      id: `default-${side}-${type}`,
      type: "leaf" as const,
      state: { type, state: {} },
    }));
  if (children.length === 0) return null;
  return {
    id: `default-${side}-tabs`,
    type: "tabs",
    currentTab: 0,
    children,
  };
}

/**
 * Registry-backed default layout for fresh/recovered vaults: the standard
 * dock tool views (left: Files/Search/Bookmarks, right: Backlinks/Outgoing
 * Links/Outline/Tags) that are actually registered, so a vault with no
 * readable snapshot boots with filled docks rather than empty auto-collapsed ones.
 */
function createRegistryDefaultSnapshot(app: App): WorkspaceSnapshotV4 {
  const base = createDefaultWorkspaceSnapshot();
  const leftTabs = defaultDockTabs("left", DEFAULT_LEFT_DOCK_VIEWS, (type) =>
    app.views.has(type),
  );
  const rightTabs = defaultDockTabs("right", DEFAULT_RIGHT_DOCK_VIEWS, (type) =>
    app.views.has(type),
  );
  const left: SerializedSidedock = {
    ...base.left,
    children: leftTabs ? [leftTabs] : base.left.children,
  };
  const right: SerializedSidedock = {
    ...base.right,
    children: rightTabs ? [rightTabs] : base.right.children,
  };
  return { ...base, left, right };
}

/**
 * Build the live runtime: headless `App` hub, imperative `Workspace`,
 * pointer `DragController`, and the debounced v4 persistence controller.
 * Creating a runtime disposes the previously registered one (vault switch)
 * and registers the runtime for command/agent-tool readers.
 */
export function createAppRuntime(
  options: CreateAppRuntimeOptions = {},
): AppRuntime {
  const previous = getAppRuntime();
  if (previous) previous.dispose();

  // Every listener this runtime installs lives on one store, disposed in
  // `runtime.dispose()`: view-registry sync, vault-change owners, the theme
  // bundle subscription, the request-close listener, and page-exit flushes.
  const disposables = new DisposableStore();

  const editorControllers = new EditorControllerRegistry();
  installEditorControllerRegistry(editorControllers);
  disposables.add(() => {
    installEditorControllerRegistry(null);
    editorControllers.clear();
  });
  const app = createApp({
    directTransport: options.directTransport ?? getOrCreateBootTransport(),
    listen: options.listen,
    initialSettings: options.initialSettings,
    editorControllers,
  });
  // Every editor document is a lease on the authority, so the one quit/vault
  // barrier flushes them directly; the registry no longer needs a drain.
  disposables.add(bindPluginHostClient(app.plugins));

  let workspaceRef: Workspace | null = null;
  let viewServicesRef: ViewServicesBundle | null = null;
  const persistence = new WorkspacePersistenceController({
    capture: () => {
      if (!workspaceRef)
        throw new Error("[appRuntime] capture before workspace");
      return workspaceRef.serialize();
    },
    write: async (snapshot, { immediate }) => {
      if (!workspaceRef) return;
      await saveWorkspaceSnapshot({
        transport: app.directTransport,
        workspace: workspaceRef,
        snapshot,
        immediate,
        state: readWorkspaceSaveState(app),
        extraFileViewStates: viewServicesRef?.drainFileViewStates() ?? [],
        viewStates: app.viewStates,
      });
    },
  });

  const workspace = new Workspace({
    views: app.views,
    persistence,
    events: createWorkspaceEventSink(app.events) satisfies WorkspaceEventSink,
  });
  workspaceRef = workspace;
  let hydrating = false;
  disposables.add(
    app.recents.subscribe(() => {
      if (!hydrating && workspace.layoutReady) workspace.requestSaveLayout();
    }),
  );
  disposables.add(
    app.events.on("workspace:active-note-changed", () => {
      const note = workspace.getActiveNote();
      if (!note?.path) return;
      app.recents.pushRecent(note.path);
    }),
  );

  // Fill the hub's wiring slots and seed the vault session snapshot:
  // `app.workspace` / `app.keymap` are attachable by design (ADR-0139 §2.6),
  // and consumers read the vault path/name/boot readiness synchronously.
  (app as { workspace?: unknown }).workspace = workspace;
  (app as { keymap?: unknown }).keymap = keybindingService;
  app.vault.setSessionInfo({
    vaultPath: options.vaultPath ?? null,
    bootReady: Boolean(options.vaultPath),
  });

  disposables.add(registerAppViews(app));
  disposables.add(bindWorkspaceRibbon(workspace, app.events));
  const drag = new DragController(workspace);
  // Session wiring with one owner (ADR-0139 §2.6): the settings store
  // projection, plugin extension sync, the plugin bridge, and closed-leaf
  // history start and dispose with this runtime.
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
  });
  viewServicesRef = viewServices;
  installViewServices(viewServices.services);
  installPickerServices(viewServices.pickerServices);
  disposables.add(() => {
    if (getViewServices() === viewServices.services) {
      installViewServices(null);
    }
    if (getPickerServices() === viewServices.pickerServices) {
      installPickerServices(null);
    }
  });

  // Vault-change owners ride the hub ingress events (ADR-0139): the tree
  // projection patches/resets/revalidates here, and mtime/ctime sorts
  // re-sort once indexing lands. Link/tag/asset views pull on the
  // visible-view cycle instead; Bases/folder/graph surfaces subscribe to
  // the typed ingress events through the view-services seam.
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
  // Batch-scoped recents pruning: a `removed` change (or a rename's old
  // path) drops matching recents, sized by the batch plus the bounded
  // recents list instead of a full tree scan.
  const pruneRecentsForBatch = (batch: {
    changes: readonly { kind: string; path: string; oldPath?: string | null }[];
  }) => {
    const removed = new Set<string>();
    for (const change of batch.changes) {
      if (change.kind === "removed") removed.add(change.path);
      if (change.oldPath && change.oldPath !== change.path) {
        removed.add(change.oldPath);
      }
    }
    if (removed.size === 0) return;
    const paths = app.recents.getPaths();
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
    app.events.on("vault:reset", () =>
      resetVaultScopedStores(() => app.plugins.reset()),
    ),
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
  disposables.add(
    (options.listen ?? platformListen)<void>("app://request-close", () => {
      void flushBeforeQuit();
    }),
  );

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
    vaultPath: options.vaultPath ?? null,
    invalidateRoute: options.invalidateRoute,
    hydrate(raw: unknown): string {
      hydrating = true;
      try {
        const result = hydrateWorkspaceSnapshot(raw, {
          vaultPath: options.vaultPath ?? undefined,
          createDefault: () => createRegistryDefaultSnapshot(app),
        });
        app.recents.setRecents(recentsFromBoot(raw));
        if (options.vaultPath) {
          app.recents.normalizePathsForVault(options.vaultPath);
        }
        // `Workspace.hydrate` commits the tree, then marks the layout ready
        // (which opens the persistence gate) — boot cannot overwrite the
        // persisted row with the empty default tree.
        workspace.hydrate(result.snapshot);
        pruneRestoredLeaves(workspace);
        const activeNote = workspace.getActiveNote();
        if (activeNote?.path) app.recents.pushRecent(activeNote.path);
        return result.source;
      } finally {
        hydrating = false;
      }
    },
    async flush(
      options?: { forceHarvest?: boolean },
    ): Promise<AppRuntimeFlushOutcome> {
      return persistence.flush(options);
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
      if (typeof window !== "undefined") {
        const host = window as unknown as Record<string, unknown>;
        if (host.__basaltAppRuntime === runtime) delete host.__basaltAppRuntime;
      }
    },
  };

  if (typeof window !== "undefined") {
    disposables.addEventListener(window, "beforeunload", flushOnPageExit);
    disposables.addEventListener(window, "pagehide", flushOnPageExit);
    (window as unknown as Record<string, unknown>).__basaltAppRuntime = runtime;
  }

  setAppRuntime(runtime);
  stopEditorContextSync = startEditorContextSync();
  return runtime;
}

export function getRegisteredAppRuntime(): AppRuntime | null {
  return getAppRuntime() as AppRuntime | null;
}
