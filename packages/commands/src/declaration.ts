import type { IDisposable } from "@workspace/utils";
import { createElement } from "react";
import type { CommandId } from "./command-ids.generated";
import { resolveIcon } from "./icons";
import type { CommandService } from "./service";
import type { CommandContextMenuConfig } from "./types";

export interface CommandKeybinding {
  key: string;
  command: CommandId;
  when?: string;
}

export interface CommandKeybindingPort {
  register(binding: CommandKeybinding): IDisposable;
}

export interface CommandDeclaration {
  id: CommandId;
  name: string;
  category?: string;
  icon: string;
  defaultKeybinding?: string;
  when?: string;
  available: () => boolean;
  action: (...args: unknown[]) => void | Promise<void>;
  contextMenu?: CommandContextMenuConfig;
  repeatable?: boolean;
}

export interface CommandDeclarationServices {
  service: CommandService;
  keybindings: CommandKeybindingPort;
}

export function defineCommand(
  declaration: CommandDeclaration,
  services: CommandDeclarationServices,
): IDisposable {
  const IconComponent = resolveIcon(declaration.icon);
  const registration = services.service.register({
    id: declaration.id,
    name: declaration.name,
    category: declaration.category,
    icon: IconComponent ? createElement(IconComponent, { size: 16 }) : undefined,
    available: declaration.available,
    action: declaration.action,
    contextMenu: declaration.contextMenu,
    repeatable: declaration.repeatable,
  });
  const keybinding = declaration.defaultKeybinding
    ? services.keybindings.register({
        key: declaration.defaultKeybinding,
        command: declaration.id,
        when: declaration.when,
      })
    : undefined;
  return {
    dispose: () => {
      registration.dispose();
      keybinding?.dispose();
    },
  };
}
