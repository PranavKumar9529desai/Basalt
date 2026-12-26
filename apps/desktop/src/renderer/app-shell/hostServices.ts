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
import { createHostPresentation, type HostPresentation } from "../shared/app/hostPresentation";
import { createHostDevBridge } from "../shared/dev/hostDevBridge";
import type { HostDevBridge } from "../shared/dev";
import { createNoopHostDevBridge } from "../shared/dev/noopDevBridge";
import { createFileDragService, type FileDragService } from "../shared/file-dnd/fileDragService";
import { createClipboardService, type ClipboardService } from "../shared/services/clipboardService";
import type { ContributionHost } from "../shared/services/ContributionHost";
import { createContributionHost } from "../shared/services/contributionHostInstance";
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
  readonly contributionHost: ContributionHost;
  readonly wasm: WasmRuntimeService<unknown>;
  readonly devBridge: HostDevBridge;
  readonly clipboard: ClipboardService & { dispose(): void };
  readonly fileDrag: FileDragService;
  readonly presentation: HostPresentation;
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
  const declarationServices = createCommandDeclarationServices(commands, keymap);
  const coreContributions = createCommandContributionHost({
    services: declarationServices,
  });
  const contributionHost = createContributionHost({
    commands: declarationServices,
  });
  const devBridge =
    import.meta.env.DEV ||
    (typeof __VITE_BENCH__ !== "undefined" && __VITE_BENCH__)
      ? createHostDevBridge(
          options.devBridgeEnabled !== undefined
            ? { enabled: options.devBridgeEnabled }
            : undefined,
        )
      : createNoopHostDevBridge();
  let disposed = false;
  let unbindEditorWasm: (() => void) | null = null;
  const wasm = createWasmRuntimeService({
    loader:
      options.wasmLoader ??
      (async () => {
        const editor = await import("../features/editor");
        if (!disposed) {
          editor.bindEditorWasmRuntime(wasm);
          unbindEditorWasm = () => editor.bindEditorWasmRuntime(null);
        }
        return editor.loadEditorWasmExports();
      }),
  });
  const clipboard = createClipboardService({
    getEndpoints: options.getEndpoints,
    onPayloadRead: (payload) => {
      devBridge.setLastPaste(payload);
    },
  });
  const fileDrag = createFileDragService();
  const presentation = createHostPresentation();

  return {
    commands,
    scopeManager,
    keymap,
    coreContributions,
    contributionHost,
    wasm,
    devBridge,
    clipboard,
    fileDrag,
    presentation,
    resetForVaultSwitch(): void {
      presentation.resetForVaultSwitch();
      fileDrag.reset();
      keymap.clearContext();
      scopeManager.reset();
    },
    dispose(): void {
      disposed = true;
      unbindEditorWasm?.();
      unbindEditorWasm = null;
      presentation.dispose();
      fileDrag.dispose();
      clipboard.dispose();
      wasm.dispose();
      contributionHost.dispose();
      coreContributions.dispose();
      keymap.dispose();
      commands.dispose();
      devBridge.dispose();
    },
  };
}
