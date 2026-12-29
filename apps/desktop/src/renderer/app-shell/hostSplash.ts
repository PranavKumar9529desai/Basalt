import { defaultThemeId, themes, type ThemeId } from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import { applyContrastLevel } from "../features/settings/runtime";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { VaultRegistryEntry } from "../features/vault/types";
export { createHostChromeController } from "./hostChrome";

export function createSplashThemeHelpers(getSettings: () => Record<string, unknown>) {
  const resolveThemeId = (): ThemeId => {
    const raw = getSettings().theme;
    return typeof raw === "string" && themes.some((t) => t.id === raw) ? (raw as ThemeId) : defaultThemeId;
  };
  const previewTheme = (id: ThemeId) => {
    if (typeof document !== "undefined") {
      applyThemeAttributes(document.documentElement, id);
      applyContrastLevel(id, Number(getSettings().themeContrast ?? 0));
    }
  };
  return { resolveThemeId, previewTheme };
}

export interface SplashMutableState {
  isIndexing: boolean;
  status: string | null;
  isCreateOpen: boolean;
  importObsidian: boolean;
  recentVaults: VaultRegistryEntry[];
}

export interface HostSplashController {
  readonly endpoints: EndpointTables;
  openVault(): Promise<void>;
  openVaultPath(path: string): Promise<void>;
  createVault(parentPath: string, name: string): Promise<boolean>;
  pickParentPath(): Promise<string | null>;
  getDefaultParentPath(): Promise<string | null>;
  setImportObsidian(enabled: boolean): void;
  refreshRecentVaults(): Promise<VaultRegistryEntry[]>;
  removeRecentVault(id: string): Promise<void>;
}

/**
 * Run the existing non-destructive Obsidian import seam (Option A) after a
 * vault finishes opening; silently no-ops when nothing is pending and reports
 * failures via `onImportWarning`.
 */
async function runPostOpenObsidianImport(
  endpoints: EndpointTables,
  callbacks?: {
    onAppliedSettings?: (applied: Record<string, unknown>) => void;
    onClearOnboardingPrompt?: () => void;
    onWarning?: (message: string) => void;
  },
): Promise<void> {
  try {
    const status = expectSuccess(
      await endpoints.queries.plan_obsidian_import({ force: false }),
    );
    if (status.state !== "pending") return;
    const report = expectSuccess(
      await endpoints.queries.apply_obsidian_import({
        expected_generation: status.generation,
        force: false,
      }),
    ) as { applied?: Record<string, unknown> } | undefined;
    if (report?.applied && typeof report.applied === "object") {
      callbacks?.onAppliedSettings?.(report.applied);
    }
    callbacks?.onClearOnboardingPrompt?.();
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.warn("[BasaltHost] Non-fatal Obsidian import error:", err);
    callbacks?.onWarning?.(`Vault opened, but Obsidian import was skipped: ${detail}`);
  }
}

function sortRecentVaults(entries: readonly VaultRegistryEntry[]): VaultRegistryEntry[] {
  return [...entries].sort((a, b) => Number(b.last_opened) - Number(a.last_opened));
}

/** Build the imperative splash actions shared by native VaultSplash and CreateVaultDialog. */
export function createHostSplashController(params: {
  readonly state: SplashMutableState;
  readonly endpoints: EndpointTables;
  readonly syncView: () => void;
  readonly isSplashActive: () => boolean;
  readonly switchVault: (path: string) => Promise<unknown>;
  readonly createNewVault: (parentPath: string, name: string) => Promise<void>;
  readonly onAppliedSettings?: (applied: Record<string, unknown>) => void;
  readonly onClearOnboardingPrompt?: () => void;
  readonly onImportWarning?: (message: string) => void;
}): HostSplashController {
  const { state, syncView } = params;
  const update = (patch: Partial<SplashMutableState>) => {
    Object.assign(state, patch);
    syncView();
  };

  const openVaultPath = async (path: string): Promise<void> => {
    if (state.isIndexing) return;
    update({ isIndexing: true, status: "Indexing vault…" });
    let opened = false;
    try {
      await params.switchVault(path);
      opened = true;
      update({ status: null });
    } catch (err) {
      update({
        status: err instanceof Error ? err.message : "Failed to open vault",
      });
    } finally {
      if (params.isSplashActive()) {
        update({ isIndexing: false });
      } else {
        state.isIndexing = false;
      }
    }
    if (opened && state.importObsidian) {
      await runPostOpenObsidianImport(params.endpoints, {
        onAppliedSettings: params.onAppliedSettings,
        onClearOnboardingPrompt: params.onClearOnboardingPrompt,
        onWarning: params.onImportWarning,
      });
    }
  };

  const refreshRecentVaults = async (): Promise<VaultRegistryEntry[]> => {
    try {
      const list = expectSuccess(await params.endpoints.queries.list_vaults());
      if (!Array.isArray(list)) return state.recentVaults;
      const sorted = sortRecentVaults(
        list.map((vault) => ({
          ...vault,
          last_opened: Number(vault.last_opened),
        })),
      );
      if (params.isSplashActive()) {
        update({ recentVaults: sorted });
      } else {
        state.recentVaults = sorted;
      }
      return sorted;
    } catch (err) {
      console.warn("[HostSplash] Failed to list vaults:", err);
      return state.recentVaults;
    }
  };

  return {
    endpoints: params.endpoints,
    async openVault() {
      if (state.isIndexing) return;
      const chosen = expectSuccess(
        await params.endpoints.hostCommands.open_vault_dialog(),
      );
      if (!chosen) return;
      await openVaultPath(chosen);
    },
    openVaultPath,
    async createVault(parentPath, name) {
      update({
        isIndexing: true,
        status: "Creating and initializing vault…",
      });
      try {
        await params.createNewVault(parentPath, name);
        update({ status: null, isCreateOpen: false });
        return true;
      } catch (err) {
        update({ status: `Error: ${String(err)}` });
        throw err;
      } finally {
        if (params.isSplashActive()) {
          update({ isIndexing: false });
        } else {
          state.isIndexing = false;
        }
      }
    },
    pickParentPath: () =>
      params.endpoints.hostCommands
        .open_vault_dialog({ title: "Choose location for new vault" })
        .then(expectSuccess),
    getDefaultParentPath: async () => {
      try {
        return await params.endpoints.queries
          .get_default_vault_parent()
          .then(expectSuccess);
      } catch {
        return null;
      }
    },
    setImportObsidian(enabled) {
      update({ importObsidian: enabled });
    },
    refreshRecentVaults,
    async removeRecentVault(id) {
      try {
        expectSuccess(await params.endpoints.queries.remove_vault({ id }));
      } catch (err) {
        console.warn("[HostSplash] Failed to remove vault:", err);
        update({
          status:
            err instanceof Error ? err.message : "Failed to remove recent vault",
        });
        return;
      }
      await refreshRecentVaults();
    },
  };
}

export function createSplashMutableState(): SplashMutableState {
  return {
    isIndexing: false,
    status: null,
    isCreateOpen: false,
    importObsidian: true,
    recentVaults: [],
  };
}

export interface CreateVaultDialogController {
  open(controller: HostSplashController): Promise<void>;
  close(): void;
}

/** Lazy CreateVaultDialog lifecycle helper owned by `BasaltHost`. */
export function createVaultDialogController(params: {
  readonly state: SplashMutableState;
  readonly getRootEl: () => HTMLElement | null;
  readonly isDisposed: () => boolean;
}): CreateVaultDialogController {
  let handle: import("../features/vault").CreateVaultDialogHandle | null = null;
  const close = (): void => {
    handle?.destroy();
    handle = null;
    params.state.isCreateOpen = false;
  };
  return {
    async open(controller: HostSplashController): Promise<void> {
      params.state.isCreateOpen = true;
      if (handle) {
        handle.update({ open: true });
        return;
      }
      const mod = await import("../features/vault");
      if (params.isDisposed() || !params.state.isCreateOpen || !params.getRootEl()) return;
      handle = mod.mountCreateVaultDialog({
        open: true,
        onOpenChange: (open) => {
          if (!open) close();
        },
        onSubmit: (parentPath, name) => controller.createVault(parentPath, name),
        onPickParent: () => controller.pickParentPath(),
        getDefaultParent: () => controller.getDefaultParentPath(),
      });
    },
    close,
  };
}

/**
 * Mount the adaptive welcome splash on `chrome` using the host's settings and
 * theme sync callbacks, then refresh recent vaults asynchronously.
 */
export function mountHostSplash(params: {
  readonly rootEl: HTMLElement;
  readonly state: SplashMutableState;
  readonly endpoints: EndpointTables;
  readonly chrome: {
    mountSplash(opts: Parameters<import("./hostChrome").HostChromeController["mountSplash"]>[0]): void;
    updateSplash(next: import("./splashView").SplashUpdatePayload): void;
  };
  readonly resolveThemeId: () => import("@workspace/theme/manifest").ThemeId;
  readonly previewTheme: (themeId: import("@workspace/theme/manifest").ThemeId) => void;
  readonly commitTheme: (themeId: import("@workspace/theme/manifest").ThemeId) => void;
  readonly isSplashActive: () => boolean;
  readonly switchVault: (path: string) => Promise<unknown>;
  readonly createNewVault: (parentPath: string, name: string) => Promise<void>;
  readonly openCreateDialog: (controller: HostSplashController) => void;
  readonly onAppliedSettings?: (applied: Record<string, unknown>) => void;
  readonly onClearOnboardingPrompt?: () => void;
  readonly onImportWarning?: (message: string) => void;
}): HostSplashController {
  const controller = createHostSplashController({
    state: params.state,
    endpoints: params.endpoints,
    syncView: () =>
      params.chrome.updateSplash({
        isIndexing: params.state.isIndexing,
        status: params.state.status,
        recentVaults: params.state.recentVaults,
        importObsidian: params.state.importObsidian,
        committedThemeId: params.resolveThemeId(),
      }),
    isSplashActive: params.isSplashActive,
    switchVault: params.switchVault,
    createNewVault: params.createNewVault,
    onAppliedSettings: params.onAppliedSettings,
    onClearOnboardingPrompt: params.onClearOnboardingPrompt,
    onImportWarning: params.onImportWarning,
  });
  params.chrome.mountSplash({
    rootEl: params.rootEl,
    isIndexing: params.state.isIndexing,
    status: params.state.status,
    recentVaults: params.state.recentVaults,
    importObsidian: params.state.importObsidian,
    committedThemeId: params.resolveThemeId(),
    onOpenVault: () => void controller.openVault(),
    onCreateVault: () => params.openCreateDialog(controller),
    onOpenRecentVault: (path) => void controller.openVaultPath(path),
    onRemoveRecentVault: (id) => void controller.removeRecentVault(id),
    onDropVaultPath: (path) => void controller.openVaultPath(path),
    onDropError: (message) => {
      params.state.status = message;
      params.chrome.updateSplash({ status: message });
    },
    onImportObsidianChange: (enabled) => controller.setImportObsidian(enabled),
    onPreviewTheme: params.previewTheme,
    onCommitTheme: params.commitTheme,
  });
  void controller.refreshRecentVaults();
  return controller;
}
