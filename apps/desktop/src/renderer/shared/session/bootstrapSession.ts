import { clearMermaidCache } from "@workspace/editor";
import { DisposableStore } from "@workspace/utils";
import { type BootResult, useVaultTreeStore } from "../../features/vault";
import { initSettings, applyThemeBundle } from "../../features/settings";
import { initWorkspacePins } from "../../features/editor";
import { useRecentsStore } from "../../features/workspace";
import { useTemplateRecentsStore } from "../../features/templates";
import { useSettingsStore } from "../../features/settings";
import { setTaskContext } from "../../features/tasks";
import {
  refreshVaultTree,
  setActiveVaultSortOrder,
  useIndexingStore,
  type FileSortOrder,
} from "../../features/vault";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { getActiveNote } from "../hooks/useActiveNote";
import { useSessionStore } from "./sessionStore";
import { registerShellCommands } from "./shellCommands";
import { startPluginBridge } from "./pluginBridge";
import { startPluginExtensionSync } from "./pluginExtensionSync";

/**
 * Hydrates all client domain stores from the immutable BootResult in guaranteed
 * topological order before the first React render commit.
 *
 * Eliminates procedural store mutation scripting from route loaders (ADR-077).
 * Each step is isolated: see `hydrateStep`.
 *
 * The imperative workspace itself hydrates later, in `WorkspaceHost`, from
 * the same boot payload (`runtime.hydrate(boot.workspace)`); this module
 * owns only the session-scoped wiring around it (ADR-0139).
 */
function hydrateStep(name: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    console.error(
      `[boot] ${name} failed; keeping defaults for that domain`,
      error,
    );
  }
}

let activeRuntime: DisposableStore | null = null;

function disposeSessionRuntime(): void {
  if (!activeRuntime) return;
  activeRuntime.dispose();
  activeRuntime = null;
}

/**
 * Session-lifetime subscriptions: recents pruning + save scheduling, task context,
 * plugin bridge/extension sync, shell commands, and the file-sort-order
 * reactions. Save scheduling rides the imperative workspace layout
 * pipeline (the persistence controller gates writes until hydration
 * commits, so boot-time store writes cannot race the first snapshot).
 */
function startSessionRuntime(boot: BootResult): void {
  disposeSessionRuntime();
  if (!boot.vault_path) return;

  const store = new DisposableStore();
  activeRuntime = store;

  const scheduleSave = () => getAppRuntime()?.workspace.requestSaveLayout();

  store.add({
    dispose: useRecentsStore.subscribe(
      (s) => s.paths,
      () => scheduleSave(),
    ),
  });
  store.add({
    dispose: useTemplateRecentsStore.subscribe(
      (s) => s.recentTemplates,
      () => scheduleSave(),
    ),
  });
  store.add({
    dispose: useVaultTreeStore.subscribe(
      (s) => s.openFolders,
      () => scheduleSave(),
    ),
  });
  store.add({
    dispose: useVaultTreeStore.subscribe(
      (s) => s.treeNodes,
      (treeNodes) => {
        useRecentsStore
          .getState()
          .pruneRecents(
            treeNodes.filter((n) => n.kind === "file").map((n) => n.path),
          );
      },
    ),
  });

  setTaskContext({
    getActivePath: () => getActiveNote()?.path ?? null,
  });
  store.add(startPluginExtensionSync());
  store.add(startPluginBridge());
  store.add(registerShellCommands());
  store.add({
    dispose: useSettingsStore.subscribe(
      (s) => (s.values.fileSortOrder ?? "name-asc") as FileSortOrder,
      (sortOrder, prevSortOrder) => {
        if (sortOrder === prevSortOrder) return;
        setActiveVaultSortOrder(sortOrder);
        void refreshVaultTree({ sortOrder, sortOnly: true });
      },
    ),
  });
  setActiveVaultSortOrder(
    (useSettingsStore.getState().values.fileSortOrder ??
      "name-asc") as FileSortOrder,
  );
  let wasComplete = useIndexingStore.getState().isComplete;
  store.add({
    dispose: useIndexingStore.subscribe((s) => {
      if (s.isComplete === wasComplete) return;
      wasComplete = s.isComplete;
      if (!s.isComplete) return;
      const sortOrder = (useSettingsStore.getState().values.fileSortOrder ??
        "name-asc") as FileSortOrder;
      if (sortOrder.startsWith("mtime-") || sortOrder.startsWith("ctime-")) {
        void refreshVaultTree({ sortOrder, sortOnly: true });
      }
    }),
  });
}

export function bootstrapSession(boot: BootResult): void {
  // Always tear down any prior runtime first (covers createNewVault, reindexVault, etc.).
  disposeSessionRuntime();
  clearMermaidCache();
  useSessionStore.getState().setVaultPath(boot.vault_path ?? null);

  // 1. Settings state (theme, font, user prefs)
  hydrateStep("settings", () => {
    initSettings(boot.settings, boot.vault_settings);
  });

  // 2. Recent files: seed the LRU from the persisted snapshot and normalize
  // paths for the active vault. The imperative workspace hydrates from the
  // same payload in `WorkspaceHost`.
  hydrateStep("recent files", () => {
    useRecentsStore.getState().setRecents(boot.workspace?.recentFiles ?? []);
    useTemplateRecentsStore
      .getState()
      .setRecents(boot.workspace?.recentTemplates ?? []);
    if (boot.vault_path) {
      useRecentsStore.getState().normalizePathsForVault(boot.vault_path);
    }
  });

  // 3. Pinned commands: the canonical store is `@workspace/commands`; the
  // workspace snapshot persists it through the adapter installed here.
  hydrateStep("pinned commands", () => {
    const initialPinned = boot.workspace?.pinnedCommands ?? [];
    initWorkspacePins(initialPinned, () => {
      getAppRuntime()?.workspace.requestSaveLayout();
    });
  });

  // 4. Initialize open folders in vault tree store
  hydrateStep("vault tree folders", () => {
    useVaultTreeStore
      .getState()
      .setOpenFolders(boot.workspace?.treeExpandedFolders ?? []);
  });

  // 5. Apply pre-compiled vault theme bundle from redb
  hydrateStep("theme bundle", () => {
    applyThemeBundle(boot.theme_bundle);
  });

  hydrateStep("session runtime", () => {
    startSessionRuntime(boot);
  });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeSessionRuntime();
  });
}
