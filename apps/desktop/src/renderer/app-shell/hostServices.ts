import {
  createCommandService,
  type CommandService,
} from "@workspace/commands/pure";
import {
  createCommandContributionHost,
  createCommandDeclarationServices,
  createKeybindingService,
  createScopeManager,
  type CommandContributionHost,
  type KeybindingService,
  type ScopeManager,
} from "@workspace/keybindings/pure";
import type { EndpointTables } from "@workspace/platform";
import { createHostDevBridge, type HostDevBridge } from "../shared/dev";
import { createFileDragService, type FileDragService } from "../shared/file-dnd";
import {
  createClipboardService,
  type ClipboardService,
} from "../shared/services/clipboardService";
import {
  createWasmRuntimeService,
  type WasmExportsLoader,
  type WasmRuntimeService,
} from "../shared/session/wasmService";

export interface HostServices {
  readonly commands: CommandService;
  readonly scopeManager: ScopeManager;
  readonly keymap: KeybindingService;
  readonly coreContributions: CommandContributionHost;
  readonly wasm: WasmRuntimeService<unknown>;
  readonly devBridge: HostDevBridge;
  readonly clipboard: ClipboardService & { dispose(): void };
  readonly fileDrag: FileDragService;
  resetForVaultSwitch(): void;
  dispose(): void;
}

export interface CreateHostServicesOptions {
  readonly getEndpoints: () => EndpointTables;
  readonly devBridgeEnabled?: boolean;
  readonly wasmLoader?: WasmExportsLoader<unknown>;
}

/**
 * Instantiate the app-lifetime host services owned by one `BasaltHost`
 * (ADR-0149): per-host command/keybinding/scope registries, core contribution
 * host, lazy WASM runtime, production-gated `HostDevBridge`, clipboard, and
 * file-drag services.
 */
export function createHostServices(
  options: CreateHostServicesOptions,
): HostServices {
  const commands = createCommandService();
  const scopeManager = createScopeManager();
  const keymap = createKeybindingService({ commands, scopeManager });
  const coreContributions = createCommandContributionHost({
    services: createCommandDeclarationServices(commands, keymap),
  });
  const devBridge = createHostDevBridge(
    options.devBridgeEnabled !== undefined
      ? { enabled: options.devBridgeEnabled }
      : undefined,
  );
  const wasm = createWasmRuntimeService({ loader: options.wasmLoader });
  const clipboard = createClipboardService({
    getEndpoints: options.getEndpoints,
    onPayloadRead: (payload) => {
      devBridge.setLastPaste(payload);
    },
  });
  const fileDrag = createFileDragService();

  return {
    commands,
    scopeManager,
    keymap,
    coreContributions,
    wasm,
    devBridge,
    clipboard,
    fileDrag,
    resetForVaultSwitch(): void {
      fileDrag.reset();
      keymap.clearContext();
      scopeManager.reset();
    },
    dispose(): void {
      fileDrag.dispose();
      clipboard.dispose();
      wasm.dispose();
      coreContributions.dispose();
      keymap.dispose();
      commands.dispose();
      devBridge.dispose();
    },
  };
}
