import type { VaultResetRegistry } from "@workspace/app-api";
import type { DisposableStore, IDisposable } from "@workspace/utils/pure";
import { applyThemeBundle } from "../features/settings/runtime";
import type { BootResult, FileSortOrder, VaultTreeIndex } from "../features/vault";
import { Workspace } from "../features/workspace";
import { pruneLeavesMissingFromTree } from "../shared/actions/workspaceLeaves";
import type { App } from "../shared/app";

type WorkspaceSnapshotV5 = ReturnType<typeof Workspace.createDefaultWorkspaceSnapshot>;
type SerializedSidedock = WorkspaceSnapshotV5["left"];
type SerializedWorkspaceTabs = Extract<
  WorkspaceSnapshotV5["left"]["children"][number],
  { type: "tabs" }
>;

export function recentsFromBoot(
  raw: unknown,
  options: { vaultPath?: string; lastKnownGood?: unknown } = {},
): string[] {
  const hydrated = Workspace.hydrateWorkspaceSnapshot(raw, {
    ...(options.vaultPath !== undefined && options.vaultPath !== ""
      ? { vaultPath: options.vaultPath }
      : {}),
    ...(options.lastKnownGood !== undefined
      ? { lastKnownGood: options.lastKnownGood }
      : {}),
  });
  return [...(hydrated.snapshot.recentFiles ?? [])];
}

/**
 * Drop restored leaves naming paths the boot tree does not contain. An empty
 * tree skips pruning entirely.
 */
export function pruneRestoredLeavesFromTree(
  workspace: Workspace,
  treeIndex: VaultTreeIndex,
): void {
  const { columns } = treeIndex;
  if (columns.count === 0) return;
  const validPaths = new Set<string>();
  for (let row = 0; row < columns.count; row++) {
    const path = columns.paths[row]!;
    validPaths.add((columns.flags[row]! & 1) !== 0 ? `folder://${path}` : path);
  }
  validPaths.add("folder://");
  pruneLeavesMissingFromTree(workspace, validPaths);
}

const DEFAULT_LEFT_DOCK_VIEWS = Object.freeze(["file-explorer", "search", "bookmarks"]);
const DEFAULT_RIGHT_DOCK_VIEWS = Object.freeze(["backlinks", "outgoing-links", "tags"]);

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

/** Registry-backed default layout for fresh/recovered vaults. */
export function createRegistryDefaultSnapshot(app: App): WorkspaceSnapshotV5 {
  const base = Workspace.createDefaultWorkspaceSnapshot();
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
import type { ContributionHost } from "../shared/services/ContributionHost";
import {
  initWorkspaceCommandRecents,
  type WorkspaceCommandRecentsController,
} from "../shared/commands/workspaceCommandRecents";
import {
  initWorkspacePins,
  type WorkspacePinsController,
} from "../shared/commands/workspacePins";
import { registerShellCommands } from "../shared/session/shellCommands";

export function createVaultResetRegistry(): VaultResetRegistry {
  const handlers = new Set<() => void | Promise<void>>();
  return {
    register(handler: () => void | Promise<void>): IDisposable {
      handlers.add(handler);
      return {
        dispose: () => {
          handlers.delete(handler);
        },
      };
    },
    async run(): Promise<void> {
      for (const handler of Array.from(handlers)) {
        try {
          await handler();
        } catch (err) {
          console.error("[VaultRuntime] reset handler failed:", err);
        }
      }
    },
    clear(): void {
      handlers.clear();
    },
  };
}

function hydrateSessionSlice(name: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    console.error(
      `[VaultRuntime] ${name} failed; keeping defaults for that domain`,
      error,
    );
  }
}

/**
 * Seed vault-lifetime session state (template recents, pinned/recent commands,
 * open folders, theme bundle, shell commands, sort-order reactions) inside a
 * `VaultRuntime`'s disposal scope instead of the retired `bootstrapSession`.
 */
export interface BootCommandPresentation {
  readonly pins: WorkspacePinsController;
  readonly recents: WorkspaceCommandRecentsController;
}

export function wireVaultSessionFromBoot(
  app: App,
  workspace: Workspace,
  boot: BootResult,
  disposables: DisposableStore,
  contributions?: ContributionHost,
  commands?: BootCommandPresentation,
): void {
  const presentation = app.presentation;
  hydrateSessionSlice("recent templates", () => {
    presentation.templates.recents
      .getState()
      .setRecents(boot.workspace?.recentTemplates ?? []);
  });
  hydrateSessionSlice("pinned commands", () => {
    const pins =
      commands?.pins ??
      initWorkspacePins([], () => {
        workspace.requestSaveLayout();
      });
    if (!commands) disposables.add(() => pins.dispose());
    pins.hydrate(boot.workspace?.pinnedCommands ?? []);
  });
  hydrateSessionSlice("recent commands", () => {
    const recents =
      commands?.recents ??
      initWorkspaceCommandRecents([], () => {
        workspace.requestSaveLayout();
      });
    if (!commands) disposables.add(() => recents.dispose());
    const ws = boot.workspace as
      | (BootResult["workspace"] & { commandRecents?: string[] })
      | undefined;
    recents.hydrate(ws?.commandRecents ?? []);
  });
  hydrateSessionSlice("vault tree folders", () => {
    const hydrated = Workspace.hydrateWorkspaceSnapshot(boot.workspace, {
      vaultPath: boot.vault_path ?? undefined,
      ...(boot.workspace_recovery !== undefined &&
      boot.workspace_recovery !== null
        ? { lastKnownGood: boot.workspace_recovery }
        : {}),
    });
    presentation.vaultTree.store
      .getState()
      .setOpenFolders(hydrated.snapshot.openFolders ?? []);
  });
  hydrateSessionSlice("theme bundle", () => {
    applyThemeBundle(boot.theme_bundle);
  });
  hydrateSessionSlice("session subscriptions", () => {
    const scheduleSave = () => workspace.requestSaveLayout();
    disposables.add({
      dispose: presentation.templates.recents.subscribe(
        (s) => s.recentTemplates,
        () => scheduleSave(),
      ),
    });
    disposables.add({
      dispose: presentation.vaultTree.store.subscribe(
        (s) => s.openFolders,
        () => scheduleSave(),
      ),
    });
    if (contributions) {
      disposables.add(registerShellCommands(contributions));
    }
    let lastSortOrder = (app.settings.get("fileSortOrder") ??
      "name-asc") as FileSortOrder;
    presentation.vaultTree.setActiveSortOrder(lastSortOrder);
    disposables.add(
      app.settings.onChanged(({ key }) => {
        if (key !== "fileSortOrder") return;
        const sortOrder = (app.settings.get("fileSortOrder") ??
          "name-asc") as FileSortOrder;
        if (sortOrder === lastSortOrder) return;
        lastSortOrder = sortOrder;
        presentation.vaultTree.setActiveSortOrder(sortOrder);
        void presentation.vaultTree.refresh.refresh({
          sortOrder,
          sortOnly: true,
        });
      }),
    );
  });
}
