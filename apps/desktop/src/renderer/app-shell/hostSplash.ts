import type { KeybindingService } from "@workspace/keybindings/pure";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { EscapeRootState } from "./reactEscapeRoot";

export interface SplashMutableState {
  isIndexing: boolean;
  status: string | null;
  isCreateOpen: boolean;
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

/** Build the splash action descriptor shared by native VaultSplash and lazy CreateVaultDialog. */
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
