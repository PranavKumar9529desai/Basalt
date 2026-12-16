import type { IDisposable } from "@workspace/utils";
import { createElement } from "react";
import COMMANDS from "./commands.json";
import type { CommandId } from "./command-ids.generated";
import { resolveIcon } from "@workspace/ui/components/icons";
import type { CommandService } from "./service";
import type {
  CommandContextMenuConfig,
  CommandMetadata,
  CommandPaletteStep,
} from "./types";
import { validateCommandDeclarations } from "./validation";

export interface CommandKeybinding {
  key: string;
  command: CommandId;
  when?: string;
  bypassIsolation?: boolean;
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
  defaultBindings?: readonly { key: string; when?: string }[];
  when?: string;
  available: () => boolean;
  action: (...args: unknown[]) => void | Promise<void>;
  contextMenu?: CommandContextMenuConfig;
  paletteStep?: () => CommandPaletteStep | undefined;
  repeatable?: boolean;
  bypassIsolation?: boolean;
}

export interface CommandDeclarationServices {
  service: CommandService;
  keybindings: CommandKeybindingPort;
}

export function commandDeclaration(
  id: CommandId,
  spec: Pick<CommandDeclaration, "available" | "action"> &
    Partial<Omit<CommandDeclaration, "id" | "available" | "action">>,
): CommandDeclaration {
  const meta = COMMANDS.find((entry) => entry.id === id);
  return {
    id,
    name: meta?.name ?? id,
    category: meta?.category,
    icon: meta?.icon ?? "command",
    ...spec,
  };
}

export class InvalidCommandDeclarationsError extends Error {
  readonly diagnostics: readonly { code: string; id: string; message: string }[];

  constructor(
    diagnostics: readonly { code: string; id: string; message: string }[],
  ) {
    super(
      `Invalid command declarations:\n${diagnostics
        .map((diagnostic) => `[${diagnostic.code}] ${diagnostic.message}`)
        .join("\n")}`,
    );
    this.name = "InvalidCommandDeclarationsError";
    this.diagnostics = diagnostics;
  }
}

export function defineCommand(
  declaration: CommandDeclaration,
  services: CommandDeclarationServices,
): IDisposable {
  const IconComponent = resolveIcon(declaration.icon);
  if (declaration.paletteStep) {
    services.service.registerStepProvider(declaration.id, declaration.paletteStep);
  }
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
  const keybindings = [
    ...(declaration.defaultKeybinding
      ? [
          services.keybindings.register({
            key: declaration.defaultKeybinding,
            command: declaration.id,
            when: declaration.when,
            bypassIsolation: declaration.bypassIsolation,
          }),
        ]
      : []),
    ...(declaration.defaultBindings ?? []).map((binding) =>
      services.keybindings.register({
        key: binding.key,
        command: declaration.id,
        when: binding.when ?? declaration.when,
        bypassIsolation: declaration.bypassIsolation,
      }),
    ),
  ];
  return {
    dispose: () => {
      registration.dispose();
      if (declaration.paletteStep) {
        services.service.unregisterStepProvider(declaration.id);
      }
      for (const keybinding of keybindings) keybinding.dispose();
    },
  };
}

export function defineCommands(
  declarations: readonly CommandDeclaration[],
  services: CommandDeclarationServices,
): IDisposable {
  const registrations = declarations.map((declaration) =>
    defineCommand(declaration, services),
  );
  return {
    dispose: () => {
      for (const registration of registrations) registration.dispose();
    },
  };
}

export interface DeclareCommandsOptions {
  manifest?: readonly CommandMetadata[];
  requiredDefaults?: Readonly<Record<string, string>>;
}

export function declareCommands(
  declarations: readonly CommandDeclaration[],
  services: CommandDeclarationServices,
  options: DeclareCommandsOptions = {},
): IDisposable {
  const diagnostics = validateCommandDeclarations({
    manifest: options.manifest ?? COMMANDS,
    declarations,
    keybindings: declarations.flatMap((declaration) => [
      ...(declaration.defaultKeybinding
        ? [{ key: declaration.defaultKeybinding, command: declaration.id }]
        : []),
      ...(declaration.defaultBindings ?? []).map((binding) => ({
        key: binding.key,
        command: declaration.id,
      })),
    ]),
    requiredDefaults: options.requiredDefaults,
  });
  if (diagnostics.length > 0) throw new InvalidCommandDeclarationsError(diagnostics);

  return defineCommands(declarations, services);
}
