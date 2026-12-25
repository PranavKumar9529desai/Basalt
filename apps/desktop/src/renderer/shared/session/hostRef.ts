import type { BasaltHost } from "@workspace/app-api";

/**
 * Extended host interface visible to session helpers (`vaultSwitch`,
 * `vaultSession`). Kept inside `shared/session/` to respect layer direction.
 */
export interface ActiveBasaltHost extends BasaltHost {
  trySwitchVault(path: string): Promise<boolean>;
  createNewVault(parentPath: string, name: string): Promise<void>;
  getSwitchSnapshot(): {
    isSwitching: boolean;
    targetVaultPath: string | null;
    statusMessage: string;
    errorMessage: string | null;
  };
  subscribeSwitchState(
    listener: (snapshot: {
      isSwitching: boolean;
      targetVaultPath: string | null;
      statusMessage: string;
      errorMessage: string | null;
    }) => void,
  ): () => void;
  dismissSwitchError(): void;
}

let activeHost: ActiveBasaltHost | null = null;

export function setActiveBasaltHost(host: ActiveBasaltHost | null): void {
  activeHost = host;
}

export function getActiveBasaltHost(): ActiveBasaltHost | null {
  return activeHost;
}

export function clearActiveBasaltHost(host?: ActiveBasaltHost): void {
  if (host === undefined || activeHost === host) {
    activeHost = null;
  }
}
