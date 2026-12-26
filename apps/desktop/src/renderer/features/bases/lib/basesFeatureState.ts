import type { ViewServices } from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";

/**
 * Host-injected runtime capabilities for the bases feature. The app-shell
 * binds the active vault's endpoint table and view services when a runtime
 * activates and clears the binding on disposal.
 */
export interface BasesHostPort {
  readonly endpoints: () => EndpointTables;
  readonly services?: ViewServices;
}

/** Active Bases tab + modifier keys captured during click capture. */
export interface PendingBasesClick {
  tabId: string;
  mode: import("@workspace/utils").LeafMode | undefined;
}

/** Vault-runtime-owned bases feature state: host port binding, transient click
 * capture, and one-shot vault tag lookup warning latch. */
export interface BasesFeatureState {
  host: BasesHostPort | null;
  pendingClick: PendingBasesClick | null;
  vaultTagLookupWarned: boolean;
  reset(): void;
  dispose(): void;
}

export function createBasesFeatureState(): BasesFeatureState {
  const state: BasesFeatureState = {
    host: null,
    pendingClick: null,
    vaultTagLookupWarned: false,
    reset(): void {
      state.pendingClick = null;
      state.vaultTagLookupWarned = false;
    },
    dispose(): void {
      state.host = null;
      state.reset();
    },
  };
  return state;
}

let activeBasesState: BasesFeatureState | null = createBasesFeatureState();

/** Install the active vault runtime's bases state; null clears it. */
export function installBasesFeatureState(
  state: BasesFeatureState | null,
): void {
  activeBasesState = state;
}

export function getBasesFeatureState(): BasesFeatureState | null {
  return activeBasesState;
}
