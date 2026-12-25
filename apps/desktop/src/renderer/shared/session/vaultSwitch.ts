import { getLiveEndpoints } from "./liveEndpoints";
import { createVanillaStore } from "@workspace/ui/components/vanillaStore";
import { expectSuccess } from "@workspace/platform";
import { getOrCreateBootTransport } from "./bootTransport";
import { flushVaultWithBarrier } from "./flushBarrier";
import { getActiveBasaltHost } from "./hostRef";
import { getEditorControllerRegistry } from "../../features/editor";
import { getAppRuntime } from "../actions/appRuntimeRef";

export interface VaultSwitchState {
  isSwitching: boolean;
  targetVaultPath: string | null;
  statusMessage: string;
  /** Retained failure (ADR-0140/19): survives `finishSwitch`, cleared by
   * the next attempt, a successful switch, or `dismissError`. */
  errorMessage: string | null;
  startSwitch: (path: string) => void;
  setStatus: (message: string) => void;
  setError: (message: string | null) => void;
  dismissError: () => void;
  finishSwitch: () => void;
}

export const useVaultSwitchStore = createVanillaStore<VaultSwitchState>((set) => ({
  isSwitching: false,
  targetVaultPath: null,
  statusMessage: "",
  errorMessage: null,
  startSwitch: (path: string) =>
    set({
      isSwitching: true,
      targetVaultPath: path,
      statusMessage: "Saving workspace…",
      errorMessage: null,
    }),
  setStatus: (statusMessage: string) => set({ statusMessage }),
  setError: (errorMessage: string | null) => set({ errorMessage }),
  dismissError: () => {
    getActiveBasaltHost()?.dismissSwitchError();
    set({ errorMessage: null });
  },
  finishSwitch: () =>
    set({ isSwitching: false, targetVaultPath: null, statusMessage: "" }),
}));

/**
 * Sync the legacy React view store from `BasaltHost`'s authoritative signal.
 * Called by `BasaltHost` on construction; returns the unsubscribe callback.
 */
export function syncVaultSwitchStoreFromHost(
  subscribe: (
    listener: (snapshot: {
      isSwitching: boolean;
      targetVaultPath: string | null;
      statusMessage: string;
      errorMessage: string | null;
    }) => void,
  ) => () => void,
): () => void {
  return subscribe((snapshot) => {
    useVaultSwitchStore.setState({
      isSwitching: snapshot.isSwitching,
      targetVaultPath: snapshot.targetVaultPath,
      statusMessage: snapshot.statusMessage,
      errorMessage: snapshot.errorMessage,
    });
  });
}

/**
 * Switch vaults through the active `BasaltHost`.
 *
 * When no `BasaltHost` is registered (isolated session unit tests), runs the
 * same canonical flush barrier and `set_vault` swap without stashing boot
 * payloads or requiring a router.
 */
export async function switchVaultOrchestrated(
  targetPath: string,
  onActivated?: () => Promise<unknown> | void,
): Promise<boolean> {
  const host = getActiveBasaltHost();
  if (host && !onActivated) {
    return host.trySwitchVault(targetPath);
  }

  const store = useVaultSwitchStore.getState();
  if (store.isSwitching) return false;
  store.startSwitch(targetPath);

  try {
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }

    store.setStatus("Saving workspace…");
    const runtime = getAppRuntime();
    const barrier = await flushVaultWithBarrier(runtime, {
      action: "switch vault",
    });
    if (!barrier.ok) {
      throw new Error(barrier.message);
    }

    runtime?.app?.resetIngressEpoch?.("vault-switch");
    const transport =
      runtime?.app?.directTransport ?? getOrCreateBootTransport();
    transport.advanceGeneration();
    store.setStatus("Loading vault cache…");
    const endpoints = runtime?.app?.endpoints ?? getLiveEndpoints();
    await endpoints.queries.set_vault({ path: targetPath }).then(expectSuccess);
    getActiveBasaltHost()?.keymap.reloadPersistence();

    if (onActivated) {
      store.setStatus("Hydrating workspace…");
      await onActivated();
    } else if (host) {
      await host.trySwitchVault(targetPath);
    }

    useVaultSwitchStore.getState().setError(null);
    getEditorControllerRegistry()?.notifyStatus?.(null);
    return true;
  } catch (err) {
    console.error("[vaultSwitch] Failed to switch vault:", err);
    const message = err instanceof Error ? err.message : String(err);
    const failure = message.startsWith("Vault switch failed:")
      ? message
      : `Vault switch failed: ${message}`;
    useVaultSwitchStore.getState().setError(failure);
    getEditorControllerRegistry()?.notifyStatus?.(failure);
    return false;
  } finally {
    store.finishSwitch();
  }
}
