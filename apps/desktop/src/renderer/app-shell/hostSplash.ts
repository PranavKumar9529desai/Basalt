import { expectSuccess, type EndpointTables } from "@workspace/platform";

export interface SplashMutableState {
  isIndexing: boolean;
  status: string | null;
  isCreateOpen: boolean;
}

export interface HostSplashController {
  readonly endpoints: EndpointTables;
  openVault(): Promise<void>;
  createVault(parentPath: string, name: string): Promise<boolean>;
  pickParentPath(): Promise<string | null>;
  getDefaultParentPath(): Promise<string | null>;
}

/** Build the imperative splash actions shared by native VaultSplash and CreateVaultDialog. */
export function createHostSplashController(params: {
  readonly state: SplashMutableState;
  readonly endpoints: EndpointTables;
  readonly syncView: () => void;
  readonly isSplashActive: () => boolean;
  readonly switchVault: (path: string) => Promise<unknown>;
  readonly createNewVault: (parentPath: string, name: string) => Promise<void>;
}): HostSplashController {
  const { state, syncView } = params;
  const update = (patch: Partial<SplashMutableState>) => {
    Object.assign(state, patch);
    syncView();
  };
  return {
    endpoints: params.endpoints,
    async openVault() {
      const chosen = expectSuccess(
        await params.endpoints.hostCommands.open_vault_dialog(),
      );
      if (!chosen) return;
      update({ isIndexing: true, status: "Indexing vault…" });
      try {
        await params.switchVault(chosen);
        update({ status: null });
      } catch (err) {
        update({
          status: err instanceof Error ? err.message : "Failed to open vault",
        });
      } finally {
        update({ isIndexing: false });
      }
    },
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
  };
}
