import { collectNoteOutline } from "@workspace/editor";
import { getPinnedCommands } from "@workspace/commands";
import { keybindingService } from "@workspace/keybindings";
import { DisposableStore } from "@workspace/utils";
import { bumpVaultRevision, type ViewStateRegistry } from "@workspace/views";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining frontmatter module only; the editor barrel would pull the full leaf graph into the boot runtime
import { parseFrontmatterSync } from "../features/editor/lib/frontmatter-wasm";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): instantiate the editor controller registry without pulling the full editor barrel into boot
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../features/editor/lib/registry";
import { useRecentsStore } from "../features/workspace";
import { useTemplateRecentsStore } from "../features/templates";
import { useSettingsStore } from "../features/settings";
import {
  refreshVaultTree,
  useVaultTreeStore,
  type FileSortOrder,
} from "../features/vault";
import {
  DragController,
  Workspace,
  type WorkspaceLeaf,
} from "../features/workspace";
import {
  installPickerServices,
  installViewServices,
  type ViewServices,
} from "@workspace/views";
// oxlint-disable basalt/no-deep-feature-imports -- the persistence module has no barrel surface yet; import its defining module directly
import {
  WorkspacePersistenceController,
  createDefaultWorkspaceSnapshot,
  hydrateWorkspaceSnapshot,
  toWorkspaceDbPayload,
  type SerializedSidedock,
  type SerializedWorkspaceNode,
  type SerializedWorkspaceTabs,
  type WorkspaceSnapshotV4,
} from "../features/workspace/persistence";
import "@workspace/ui/components/tabs/tab-chrome.css";
import "../features/workspace/styles/workspace.css";
import "../features/workspace/dnd/dnd.css";
// oxlint-enable basalt/no-deep-feature-imports
import {
  createApp,
  createPlatformTransport,
  type App,
  type CoreTransport,
} from "../shared/app";
import {
  clearAppRuntime,
  getAppRuntime,
  setAppRuntime,
  type AppRuntimeFlushOutcome,
  type AppRuntimeLike,
} from "../shared/actions/appRuntimeRef";
import { flushBeforeQuit } from "../shared/actions/quitFlush";
import { startEditorContextSync } from "../shared/actions/activeEditor";
import { pruneLeavesMissingFromTree } from "../shared/actions/workspaceLeaves";
import { bindWorkspaceRibbon } from "./bindWorkspaceRibbon";
import { trackClosedLeaves } from "../shared/actions/closedLeaves";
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
}

export interface CreateAppRuntimeOptions {
  vaultPath?: string | null;
  transport?: CoreTransport;
  initialSettings?: Record<string, unknown>;
  invalidateRoute?: () => Promise<void> | void;
}

function isPersistablePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    !path.startsWith("view://") &&
    !path.startsWith("folder://")
  );
}

function harvestFileViewStates(
  workspace: Workspace,
  viewStates: ViewStateRegistry,
): Array<{ path: string; state: string }> {
  const pathByLeafId = new Map<string, string>();
  for (const leaf of workspace.getAllLeaves()) {
    const path = leaf.state.path;
    if (isPersistablePath(path)) pathByLeafId.set(leaf.id, path);
  }
  const rows: Array<{ path: string; state: string }> = [];
  for (const [tabId, state] of Object.entries(viewStates.harvestAll())) {
    if (!state || typeof state !== "object") continue;
    const path = pathByLeafId.get(tabId);
    if (path) rows.push({ path, state: JSON.stringify(state) });
  }
  return rows;
}

/**
 * One `save_workspace_state` write for the v4 layout. The v4 snapshot rides
 * in the opaque `tabs.root` slot (see `toWorkspaceDbPayload`); the outer
 * legacy fields the boot sequence still reads (pinned commands, recents,
 * expanded folders) are merged alongside so a v4 vault boots identically
 * through both readers until the legacy store is deleted.
 */
export async function saveWorkspaceSnapshot(
  transport: CoreTransport,
  workspace: Workspace,
  snapshot: WorkspaceSnapshotV4,
  immediate: boolean,
  extraFileViewStates: Array<{ path: string; state: string }> = [],
  viewStates?: ViewStateRegistry,
): Promise<void> {
  const merged = {
    ...toWorkspaceDbPayload(snapshot),
    pinnedCommands: getPinnedCommands(),
    // Live open folders are authoritative: the snapshot's vaultTree slice is
    // the hydrated value and goes stale the moment the user folds a folder.
    treeExpandedFolders: Array.from(useVaultTreeStore.getState().openFolders),
    recentFiles: [...useRecentsStore.getState().paths],
    recentTemplates: [...useTemplateRecentsStore.getState().recentTemplates],
  };
  const harvested = viewStates ? harvestFileViewStates(workspace, viewStates) : [];
  const byPath = new Map(harvested.map((row) => [row.path, row]));
  for (const row of extraFileViewStates) byPath.set(row.path, row);
  await transport.query("save_workspace_state", {
    snapshot: merged,
    file_view_states: [...byPath.values()],
    immediate,
  });
}

/**
 * Boot-time dimension normalization: v3 pane sizes are fractions in (0, 1]
 * while v4 split dimensions are percents, and early migrated snapshots
 * already persisted fraction values into v4 rows. Rescale fractional
 * dimensions to percents so every boot (legacy or migrated) lays out right.
 */
function normalizeNodeDimensions(
  node: SerializedWorkspaceNode,
): SerializedWorkspaceNode {
  const dimension =
    node.dimension !== undefined && node.dimension > 0 && node.dimension <= 1
      ? node.dimension * 100
      : node.dimension;
  if (node.type === "tabs") {
    return dimension === node.dimension ? node : { ...node, dimension };
  }
  return {
    ...node,
    ...(dimension !== node.dimension ? { dimension } : {}),
    children: node.children.map((child) => normalizeNodeDimensions(child)),
  };
}

function normalizeSnapshotDimensions(
  snapshot: WorkspaceSnapshotV4,
): WorkspaceSnapshotV4 {
  return {
    ...snapshot,
    main: normalizeNodeDimensions(snapshot.main),
    left: {
      ...snapshot.left,
      children: snapshot.left.children.map((child) =>
        normalizeNodeDimensions(child),
      ),
    },
    right: {
      ...snapshot.right,
      children: snapshot.right.children.map((child) =>
        normalizeNodeDimensions(child),
      ),
    },
  };
}

function pushRecent(leaf: WorkspaceLeaf | null): void {
  const path = leaf?.state.path;
  if (
    typeof path === "string" &&
    path.length > 0 &&
    !path.startsWith("view://")
  ) {
    useRecentsStore.getState().pushRecent(path);
  }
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

  const transport = options.transport ?? createPlatformTransport();
  const editorControllers = new EditorControllerRegistry();
  installEditorControllerRegistry(editorControllers);
  disposables.add(() => {
    installEditorControllerRegistry(null);
    editorControllers.clear();
  });
  const app = createApp({
    transport,
    initialSettings: options.initialSettings,
    collectOutline: collectNoteOutline,
    parseFrontmatter: (text) => parseFrontmatterSync(text),
    editorControllers,
  });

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
      await saveWorkspaceSnapshot(
        transport,
        workspaceRef,
        snapshot,
        immediate,
        viewServicesRef?.drainFileViewStates() ?? [],
        app.viewStates,
      );
    },
  });

  const workspace = new Workspace({
    views: app.views,
    persistence,
    onActiveLeafChange: (leaf) => pushRecent(leaf),
  });
  workspaceRef = workspace;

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
  disposables.add(bindWorkspaceRibbon(workspace));
  const drag = new DragController(workspace);
  trackClosedLeaves(workspace);

  const viewServices = createViewServices({
    app,
    workspace,
    vaultPath: options.vaultPath ?? null,
  });
  viewServicesRef = viewServices;
  installViewServices(viewServices.services);
  installPickerServices(viewServices.pickerServices);

  // Vault-change owners ride the hub ingress events (ADR-0139): the tree
  // projection patches/resets/revalidates here, the graph revision bumps on
  // every invalidation, and mtime/ctime sorts re-sort once indexing lands.
  // Link/tag/asset views pull on the visible-view cycle instead.
  const bumpGraphRevision = () => bumpVaultRevision();
  const refreshTreeAndGraph = () => {
    void refreshVaultTree();
    bumpVaultRevision();
  };
  const resortTreeOnComplete = () => {
    const sortOrder = (useSettingsStore.getState().values.fileSortOrder ??
      "name-asc") as FileSortOrder;
    if (sortOrder.startsWith("mtime-") || sortOrder.startsWith("ctime-")) {
      void refreshVaultTree({ sortOrder, sortOnly: true });
    }
  };
  for (const off of [
    app.events.on("vault:changed", (batch) =>
      useVaultTreeStore.getState().applyVaultChanges(batch),
    ),
    app.events.on("vault:changed", bumpGraphRevision),
    app.events.on("vault:reset", (payload) => {
      if (payload.generation === null || !options.vaultPath) {
        useVaultTreeStore.getState().reset();
      } else {
        refreshTreeAndGraph();
      }
    }),
    app.events.on("vault:reset", bumpGraphRevision),
    app.events.on("vault:stage", (payload) => {
      if (
        payload.stage === "ready" &&
        options.vaultPath &&
        useVaultTreeStore.getState().treeNodes.length === 0
      ) {
        void refreshVaultTree();
      }
    }),
    app.events.on("vault:revalidated", refreshTreeAndGraph),
    app.events.on("vault:indexing-complete", refreshTreeAndGraph),
    app.events.on("vault:indexing-complete", resortTreeOnComplete),
    app.events.on("theme:bundle-updated", applyThemeBundlePayload),
  ]) {
    disposables.add(off);
  }
  disposables.add(
    transport.listen<void>("app://request-close", () => {
      void flushBeforeQuit();
    }),
  );

  let disposed = false;
  let stopEditorContextSync: (() => void) | null = null;
  const flushOnPageExit = () => {
    void persistence.flush();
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
      const result = hydrateWorkspaceSnapshot(raw, {
        vaultPath: options.vaultPath ?? undefined,
        createDefault: () => createRegistryDefaultSnapshot(app),
      });
      // `Workspace.hydrate` commits the tree, then marks the layout ready
      // (which opens the persistence gate) — boot cannot overwrite the
      // persisted row with the empty default tree.
      workspace.hydrate(normalizeSnapshotDimensions(result.snapshot));
      pruneRestoredLeaves(workspace);
      pushRecent(workspace.activeLeaf);
      return result.source;
    },
    async flush(): Promise<AppRuntimeFlushOutcome> {
      return persistence.flush();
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
