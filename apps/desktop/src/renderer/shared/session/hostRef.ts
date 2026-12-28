import type { BasaltHost } from "@workspace/app-api";
import type { CommandService } from "@workspace/commands/pure";
import type {
  CommandContributionHost,
  KeybindingService,
  ScopeManager,
} from "@workspace/keybindings/pure";
import type { HostDevBridge } from "../dev";
import type { FileDragService } from "../file-dnd/fileDragService";
import type { ClipboardService } from "../services/clipboardService";
import type { WasmRuntimeService } from "./wasmService";
import type { HostPresentation } from "../app/hostPresentation";

/**
 * Extended host interface visible to session helpers (`vaultSwitch`,
 * `vaultSession`, shared commands/actions). Kept inside `shared/session/`
 * to respect layer direction.
 */
export interface ActiveBasaltHost extends BasaltHost {
  readonly commands: CommandService;
  readonly keymap: KeybindingService;
  readonly scopeManager: ScopeManager;
  readonly coreContributions: CommandContributionHost;
  readonly clipboard: ClipboardService;
  readonly fileDrag: FileDragService;
  readonly wasm: WasmRuntimeService<unknown>;
  readonly devBridge: HostDevBridge;
  readonly services: { readonly presentation: HostPresentation };
  readonly overlayHost: {
    readonly notices: {
      show(input: { message: string; scope?: "host" | "vault" }): unknown;
    };
  };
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
