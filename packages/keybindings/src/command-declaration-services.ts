import {
  commandService,
  type CommandDeclarationServices,
  type CommandService,
} from "@workspace/commands/pure";
import type { IDisposable } from "@workspace/utils/pure";
import {
  keybindingService,
  type KeybindingService,
} from "./keybinding-service";

export function createCommandDeclarationServices(
  commands: CommandService,
  keybindings: KeybindingService,
): CommandDeclarationServices {
  return {
    service: commands,
    keybindings: {
      register(binding): IDisposable {
        keybindings.register(binding);
        return {
          dispose: () => keybindings.unregister(binding.key),
        };
      },
    },
  };
}

/**
 * Legacy singleton services retained solely for unowned callers outside
 * ticket #623. Prefer `createCommandDeclarationServices()`.
 */
export const commandDeclarationServices: CommandDeclarationServices =
  createCommandDeclarationServices(commandService, keybindingService);
