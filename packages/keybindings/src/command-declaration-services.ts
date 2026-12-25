import {
  type CommandDeclarationServices,
  type CommandService,
} from "@workspace/commands/pure";
import type { IDisposable } from "@workspace/utils/pure";
import type { KeybindingService } from "./keybinding-service";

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
