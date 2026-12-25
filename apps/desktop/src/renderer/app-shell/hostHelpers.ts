import type { KeybindingService } from "@workspace/keybindings/pure";
import {
  createSpellcheck,
  expectSuccess,
  type EndpointTables,
} from "@workspace/platform";
import { applyThemeBundle } from "../features/settings/runtime";
import {
  decodeBinaryTree,
  useVaultTreeStore,
  type BootResult,
} from "../features/vault";
import type { SettingsClient } from "../shared/app";
import {
  pruneRestoredLeavesFromTree,
  type AppRuntime,
} from "./appRuntime";
import type { EscapeRootState } from "./reactEscapeRoot";

export function clearMermaidCacheIfLoaded(): void {
  if (typeof document === "undefined") return;
  if (!document.querySelector(".cm-editor")) return;
  void import("@workspace/editor").then((m) => m.clearMermaidCache());
}

/**
 * Apply boot/switch settings overlay, spellcheck languages, and compiled
 * theme bundle onto host-lifetime services.
 */
export function applyBootHostState(
  boot: BootResult,
  settings: SettingsClient,
  endpoints: EndpointTables,
): void {
  clearMermaidCacheIfLoaded();
  settings.replaceVaultOverlay(boot.settings, boot.vault_settings);
  const merged = settings.getAll();
  try {
    const spellcheck = createSpellcheck(endpoints);
    const platform = spellcheck.platform();
    if (platform === "win32" || platform === "linux") {
      const langs = Array.isArray(merged.spellcheckLanguages)
        ? merged.spellcheckLanguages.filter(
            (l): l is string => typeof l === "string",
          )
        : [];
      void spellcheck.setLanguages(langs);
    }
  } catch (error) {
    console.error("[BasaltHost] spellcheck init failed:", error);
  }
  applyThemeBundle(boot.theme_bundle);
}

/**
 * Pull the vault tree bytes concurrently with boot/switch and reconcile
 * restored leaves regardless of settle order.
 */
export function startHostTreeSeed(options: {
  boot: BootResult;
  endpoints: EndpointTables;
  earlyRawPromise?: Promise<ArrayBuffer | ArrayBufferView | null>;
  isStale: () => boolean;
  runtime: AppRuntime | null;
}): void {
  if (!options.boot.vault_path) return;
  void (async () => {
    try {
      let raw: ArrayBuffer | ArrayBufferView | null = options.earlyRawPromise
        ? await options.earlyRawPromise
        : null;
      if (!raw) {
        const outcome = await options.endpoints.bulk.get_vault_tree({});
        if (!outcome.ok) {
          throw new Error(
            `[boot] ${outcome.error.code}: ${outcome.error.message}`,
          );
        }
        raw = outcome.value;
      }
      if (options.isStale()) return;
      const tree = decodeBinaryTree(raw);
      useVaultTreeStore.getState().setTreeNodes(tree);
      if (options.runtime) {
        pruneRestoredLeavesFromTree(options.runtime.workspace);
      }
    } catch (err) {
      console.error("[BasaltHost] tree seed failed:", err);
    }
  })();
}

export interface HostSplashController {
  readonly endpoints: EndpointTables;
  readonly keymap: KeybindingService;
  isIndexing: boolean;
  status: string | null;
  isCreateOpen: boolean;
  isSplashActive(): boolean;
  rerender(): Promise<void>;
  switchVault(path: string): Promise<unknown>;
  createNewVault(parentPath: string, name: string): Promise<void>;
}

/** Build the splash action descriptor passed to native VaultSplash and lazy CreateVaultDialog. */
export interface SplashMutableState {
  isIndexing: boolean;
  status: string | null;
  isCreateOpen: boolean;
}

export function createHostSplashState(params: {
  readonly state: SplashMutableState;
  readonly endpoints: EndpointTables;
  readonly keymap: KeybindingService;
  readonly syncView: () => void;
  readonly isSplashActive: () => boolean;
  readonly rerender: () => Promise<void>;
  readonly switchVault: (path: string) => Promise<unknown>;
  readonly createNewVault: (parentPath: string, name: string) => Promise<void>;
}): EscapeRootState {
  const { state, syncView } = params;
  return buildHostSplashState({
    endpoints: params.endpoints,
    keymap: params.keymap,
    get isIndexing() { return state.isIndexing; },
    set isIndexing(value: boolean) { state.isIndexing = value; syncView(); },
    get status() { return state.status; },
    set status(value: string | null) { state.status = value; syncView(); },
    get isCreateOpen() { return state.isCreateOpen; },
    set isCreateOpen(value: boolean) { state.isCreateOpen = value; },
    isSplashActive: params.isSplashActive,
    rerender: () => {
      syncView();
      return params.rerender();
    },
    switchVault: params.switchVault,
    createNewVault: params.createNewVault,
  });
}

export function buildHostSplashState(
  controller: HostSplashController,
): EscapeRootState {
  return {
    mode: "splash",
    keymap: controller.keymap,
    splash: {
      isIndexing: controller.isIndexing,
      status: controller.status,
      isCreateOpen: controller.isCreateOpen,
      onCreateOpenChange: (open: boolean) => {
        controller.isCreateOpen = open;
        void controller.rerender();
      },
      onOpenVault: async () => {
        const chosen = expectSuccess(
          await controller.endpoints.hostCommands.open_vault_dialog(),
        );
        if (!chosen) return;
        controller.isIndexing = true;
        controller.status = "Indexing vault…";
        await controller.rerender();
        try {
          await controller.switchVault(chosen);
          controller.status = null;
        } catch (err) {
          controller.status =
            err instanceof Error ? err.message : "Failed to open vault";
        } finally {
          controller.isIndexing = false;
          if (controller.isSplashActive()) {
            await controller.rerender();
          }
        }
      },
      onCreateVaultSubmit: async (parentPath: string, name: string) => {
        controller.isIndexing = true;
        controller.status = "Creating and initializing vault…";
        await controller.rerender();
        try {
          await controller.createNewVault(parentPath, name);
          controller.status = null;
          controller.isCreateOpen = false;
          return true;
        } catch (err) {
          controller.status = `Error: ${String(err)}`;
          throw err;
        } finally {
          controller.isIndexing = false;
          if (controller.isSplashActive()) {
            await controller.rerender();
          }
        }
      },
      onPickParentPath: () =>
        controller.endpoints.hostCommands
          .open_vault_dialog({ title: "Choose location for new vault" })
          .then(expectSuccess),
      getDefaultParentPath: async () => {
        try {
          return await controller.endpoints.queries
            .get_default_vault_parent()
            .then(expectSuccess);
        } catch {
          return null;
        }
      },
    },
  };
}
