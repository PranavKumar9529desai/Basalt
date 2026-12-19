import { clearMermaidCache } from "@workspace/editor";
import { DisposableStore } from "@workspace/utils";
import { type BootResult, useVaultTreeStore } from "../../features/vault";
import { createSpellcheck } from "@workspace/platform";
import { getBootEndpoints } from "./bootTransport";
import {
  mergeSettings,
  SETTINGS_DEFAULTS,
  applyThemeBundle,
} from "../../features/settings";
import { useRecentsStore } from "../../features/workspace";
import { useTemplateRecentsStore } from "../../features/templates";
import { useSettingsStore } from "../../features/settings";
import { setTaskContext } from "../../features/tasks";
import {
  refreshVaultTree,
  setActiveVaultSortOrder,
  type FileSortOrder,
} from "../../features/vault";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { initWorkspacePins } from "../commands/workspacePins";
import { initWorkspaceCommandRecents } from "../commands/workspaceCommandRecents";
import { getActiveNote } from "../hooks/useActiveNote";
import { registerShellCommands } from "./shellCommands";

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
 * Session-lifetime subscriptions: save scheduling for recents and folder
 * state, task context, shell commands, and the file-sort-order reactions.
 * Plugin extension sync, the plugin bridge, closed-leaf tracking, and the
 * settings projection start with `AppRuntime` instead (ADR-0139 §2.6);
 * recents pruning against vault changes rides the runtime's batch handler.
 * Save scheduling rides the imperative workspace layout pipeline (the
 * persistence controller gates writes until hydration commits, so boot-time
 * store writes cannot race the first snapshot).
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
  setTaskContext({
    getActivePath: () => getActiveNote()?.path ?? null,
  });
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
  // The indexing-complete re-sort rides `app.events` in the app runtime
  // (see `app-shell/appRuntime.ts`); the active vault path reads from the
  // boot result's `vault_path` / the runtime's `vaultPath`.
}

export function bootstrapSession(boot: BootResult): void {
  // Always tear down any prior runtime first (covers createNewVault, reindexVault, etc.).
  disposeSessionRuntime();
  clearMermaidCache();

  // 1. Settings state (theme, font, user prefs): boot payload merged
  // app ⊕ vault (vault wins) through the bound owner (or the pre-bind
  // projection); the startup spellcheck-language apply lives here, on the
  // real boot path, rather than in a settings-data wrapper.
  hydrateStep("settings", () => {
    const merged = {
      ...SETTINGS_DEFAULTS,
      ...boot.settings,
      ...boot.vault_settings,
    };
    mergeSettings(merged);
    const spellcheck = createSpellcheck(getBootEndpoints());
    const platform = spellcheck.platform();
    if (platform === "win32" || platform === "linux") {
      const langs = Array.isArray(merged.spellcheckLanguages)
        ? merged.spellcheckLanguages.filter(
            (l): l is string => typeof l === "string",
          )
        : [];
      void spellcheck.setLanguages(langs);
    }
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

  // 4. Recent commands: the canonical store is `@workspace/commands`; the
  // workspace snapshot persists it through the adapter installed here.
  hydrateStep("recent commands", () => {
    const workspace = boot.workspace as
      | (BootResult["workspace"] & { commandRecents?: string[] })
      | undefined;
    initWorkspaceCommandRecents(workspace?.commandRecents ?? [], () => {
      getAppRuntime()?.workspace.requestSaveLayout();
    });
  });

  // 5. Initialize open folders in vault tree store
  hydrateStep("vault tree folders", () => {
    useVaultTreeStore
      .getState()
      .setOpenFolders(boot.workspace?.treeExpandedFolders ?? []);
  });

  // 6. Apply pre-compiled vault theme bundle from redb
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
