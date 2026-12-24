import {
  commandService,
  type CommandDeclarationServices,
} from "@workspace/commands/pure";
import type { IDisposable } from "@workspace/utils/pure";
import { keybindingService } from "./keybinding-service";

export const commandDeclarationServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: {
    register(binding): IDisposable {
      keybindingService.register(binding);
      return {
        dispose: () => keybindingService.unregister(binding.key),
      };
    },
  },
};
