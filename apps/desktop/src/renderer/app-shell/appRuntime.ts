import { collectNoteOutline } from "@workspace/editor";
import { getPinnedCommands } from "@workspace/commands";
import { viewStateRegistry } from "@workspace/views";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining frontmatter module only; the editor barrel would pull the full leaf graph into the boot runtime
import { parseFrontmatterSync } from "../features/editor/lib/frontmatter-wasm";
import { useRecentsStore } from "../features/tabs";
import { useTemplateRecentsStore } from "../features/templates";
import { useVaultTreeStore } from "../features/vault";
import { Workspace, type WorkspaceLeaf } from "../features/workspace";
// oxlint-disable basalt/no-deep-feature-imports -- the imperative workspace dnd/persistence modules have no barrel surface yet (features/workspace is read-only in this slice); import their defining modules directly
import { DragController } from "../features/workspace/dnd";
import {
  WorkspacePersistenceController,
  hydrateWorkspaceSnapshot,
  toWorkspaceDbPayload,
  type SerializedWorkspaceNode,
  type WorkspaceSnapshotV4,
} from "../features/workspace/persistence";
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
import { workspacePersistence } from "../shared/services/workspacePersistence";
import { registerAppViews } from "./appViews";
import "./registrations";

export interface AppRuntime extends AppRuntimeLike {
  readonly app: App;
  readonly workspace: Workspace;
  readonly drag: DragController;
  readonly persistence: WorkspacePersistenceController;
  hydrate(raw: unknown): string;
}

export interface CreateAppRuntimeOptions {
  vaultPath?: string | null;
  transport?: CoreTransport;
  initialSettings?: Record<string, unknown>;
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
): Array<{ path: string; state: string }> {
  const pathByLeafId = new Map<string, string>();
  for (const leaf of workspace.getAllLeaves()) {
    const path = leaf.state.path;
    if (isPersistablePath(path)) pathByLeafId.set(leaf.id, path);
  }
  const rows: Array<{ path: string; state: string }> = [];
  for (const [tabId, state] of Object.entries(viewStateRegistry.harvestAll())) {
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
): Promise<void> {
  const merged = {
    ...toWorkspaceDbPayload(snapshot),
    pinnedCommands: getPinnedCommands(),
    treeExpandedFolders:
      snapshot.vaultTree?.expandedPaths ??
      Array.from(useVaultTreeStore.getState().openFolders),
    recentFiles: [...useRecentsStore.getState().paths],
    recentTemplates: [...useTemplateRecentsStore.getState().recentTemplates],
  };
  await transport.query("save_workspace_state", {
    snapshot: merged,
    file_view_states: harvestFileViewStates(workspace),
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
 * Build the live runtime: headless `App` hub, imperative `Workspace`,
 * pointer `DragController`, and the debounced v4 persistence controller.
 * Creating a runtime disposes the previously registered one (vault switch),
 * pauses the legacy store persistence so the two writers cannot race, and
 * registers the runtime for command/agent-tool readers.
 */
export function createAppRuntime(
  options: CreateAppRuntimeOptions = {},
): AppRuntime {
  const previous = getAppRuntime();
  if (previous) previous.dispose();

  const transport = options.transport ?? createPlatformTransport();
  const app = createApp({
    transport,
    initialSettings: options.initialSettings,
    collectOutline: collectNoteOutline,
    parseFrontmatter: (text) => parseFrontmatterSync(text),
  });

  let workspaceRef: Workspace | null = null;
  const persistence = new WorkspacePersistenceController({
    capture: () => {
      if (!workspaceRef)
        throw new Error("[appRuntime] capture before workspace");
      return workspaceRef.serialize();
    },
    write: async (snapshot, { immediate }) => {
      if (!workspaceRef) return;
      await saveWorkspaceSnapshot(transport, workspaceRef, snapshot, immediate);
    },
  });

  const workspace = new Workspace({
    views: app.views,
    persistence,
    onActiveLeafChange: (leaf) => pushRecent(leaf),
  });
  workspaceRef = workspace;

  registerAppViews(app);
  const drag = new DragController(workspace);

  // The legacy persistence service keeps owning recents/file-view-state
  // harvesting hooks installed by the session runtime; pausing it stops its
  // v3 snapshot writes from racing the v4 controller.
  workspacePersistence.pause();

  let disposed = false;
  const flushOnPageExit = () => {
    void persistence.flush();
  };

  const runtime: AppRuntime = {
    app,
    workspace,
    drag,
    persistence,
    vaultPath: options.vaultPath ?? null,
    hydrate(raw: unknown): string {
      const result = hydrateWorkspaceSnapshot(raw, {
        vaultPath: options.vaultPath ?? undefined,
      });
      // `Workspace.hydrate` commits the tree, then marks the layout ready
      // (which opens the persistence gate) — boot cannot overwrite the
      // persisted row with the empty default tree.
      workspace.hydrate(normalizeSnapshotDimensions(result.snapshot));
      pushRecent(workspace.activeLeaf);
      return result.source;
    },
    async flush(): Promise<AppRuntimeFlushOutcome> {
      return persistence.flush();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("beforeunload", flushOnPageExit);
        window.removeEventListener("pagehide", flushOnPageExit);
      }
      drag.dispose();
      workspace.dispose();
      persistence.dispose();
      app.dispose();
      workspacePersistence.resume();
      clearAppRuntime(runtime);
      if (typeof window !== "undefined") {
        const host = window as unknown as Record<string, unknown>;
        if (host.__basaltAppRuntime === runtime) delete host.__basaltAppRuntime;
      }
    },
  };

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", flushOnPageExit);
    window.addEventListener("pagehide", flushOnPageExit);
    (window as unknown as Record<string, unknown>).__basaltAppRuntime = runtime;
  }

  setAppRuntime(runtime);
  return runtime;
}

export function getRegisteredAppRuntime(): AppRuntime | null {
  return getAppRuntime() as AppRuntime | null;
}
