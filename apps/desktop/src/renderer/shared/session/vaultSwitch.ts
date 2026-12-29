import { getLiveEndpoints } from "./liveEndpoints";
import { expectSuccess } from "@workspace/platform";
import { getOrCreateBootTransport } from "./bootTransport";
import { flushVaultWithBarrier } from "./flushBarrier";
import { getActiveBasaltHost } from "./hostRef";
import { getEditorControllerRegistry } from "../../features/editor/runtime";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { getOptionalHostPresentation } from "../app/hostPresentation";
import {
  createVaultSwitchStore,
  type VaultSwitchState,
  type VaultSwitchStore,
} from "./vaultSwitchState";

export type { VaultSwitchState } from "./vaultSwitchState";

const DEFAULT_VAULT_SWITCH_STATE: VaultSwitchState = Object.freeze({
  isSwitching: false,
  targetVaultPath: null,
  statusMessage: "",
  errorMessage: null,
  startSwitch: () => {},
  setStatus: () => {},
  setError: () => {},
  dismissError: () => {},
  finishSwitch: () => {},
});

/**
 * Host-owned vault-switch state facade. The active `BasaltHost` owns the
 * authoritative presentation store; this view exposes it under the legacy
 * store-shaped API used by the host integration tests without introducing
 * module-level mutable state.
 */
export const useVaultSwitchStore = Object.freeze({
  getState(): VaultSwitchState {
    return (
      getOptionalHostPresentation()?.vaultSwitch.getState() ??
      DEFAULT_VAULT_SWITCH_STATE
    );
  },
  setState(
    partial:
      | Partial<VaultSwitchState>
      | ((state: VaultSwitchState) => Partial<VaultSwitchState>),
  ): void {
    getOptionalHostPresentation()?.vaultSwitch.setState(partial);
  },
  subscribe(
    listener: (state: VaultSwitchState, previous: VaultSwitchState) => void,
    selectorListener?: (selected: unknown, previous: unknown) => void,
  ): () => void {
    const store = getOptionalHostPresentation()?.vaultSwitch;
    if (!store) return () => {};
    if (selectorListener) {
      return store.subscribe(
        listener as (state: VaultSwitchState) => unknown,
        selectorListener,
      );
    }
    return store.subscribe(listener);
  },
});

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
  storeOverride?: VaultSwitchStore,
): Promise<boolean> {
  const host = getActiveBasaltHost();
  if (host && !onActivated) {
    return host.trySwitchVault(targetPath);
  }

  const store =
    storeOverride ??
    getOptionalHostPresentation()?.vaultSwitch ??
    createVaultSwitchStore();
  const state = store.getState();
  if (state.isSwitching) return false;
  state.startSwitch(targetPath);

  try {
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }

    store.getState().setStatus("Saving workspace…");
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
    store.getState().setStatus("Loading vault cache…");
    const endpoints = runtime?.app?.endpoints ?? getLiveEndpoints();
    await endpoints.queries.set_vault({ path: targetPath }).then(expectSuccess);
    getActiveBasaltHost()?.keymap.reloadPersistence();

    if (onActivated) {
      store.getState().setStatus("Hydrating workspace…");
      await onActivated();
    } else if (host) {
      await host.trySwitchVault(targetPath);
    }

    store.getState().setError(null);
    getEditorControllerRegistry()?.notifyStatus?.(null);
    return true;
  } catch (err) {
    console.error("[vaultSwitch] Failed to switch vault:", err);
    const message = err instanceof Error ? err.message : String(err);
    const failure = message.startsWith("Vault switch failed:")
      ? message
      : `Vault switch failed: ${message}`;
    store.getState().setError(failure);
    getEditorControllerRegistry()?.notifyStatus?.(failure);
    return false;
  } finally {
    store.getState().finishSwitch();
  }
}
