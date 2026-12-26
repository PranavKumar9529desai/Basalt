import type { CommandDeclaration } from "./declaration";
import { resolveIconName } from "@workspace/icons";
import type { CommandMetadata } from "./types";

export type CommandDiagnosticCode =
  | "manifest-id-without-handler"
  | "handler-without-manifest-id"
  | "unknown-icon"
  | "duplicate-command-id"
  | "unknown-keybinding-target"
  | "missing-default-keybinding"
  | "required-default-without-declaration";

export interface CommandDiagnostic {
  code: CommandDiagnosticCode;
  id: string;
  message: string;
}

export interface CommandValidationInput {
  manifest: readonly CommandMetadata[];
  declarations: readonly CommandDeclaration[];
  keybindings: readonly { key: string; command?: string; action?: string }[];
  requiredDefaults?: Readonly<Record<string, string>>;
}

export function declarationKeybindings(
  declarations: readonly CommandDeclaration[],
): { key: string; command: string; when?: string }[] {
  return declarations.flatMap((declaration) => [
    ...(declaration.defaultKeybinding
      ? [
          {
            key: declaration.defaultKeybinding,
            command: declaration.id,
            ...(declaration.when ? { when: declaration.when } : {}),
          },
        ]
      : []),
    ...(declaration.defaultBindings ?? []).map((binding) => ({
      key: binding.key,
      command: declaration.id,
      ...(binding.when ?? declaration.when
        ? { when: binding.when ?? declaration.when }
        : {}),
    })),
  ]);
}

export function validateCommandDeclarations(
  input: CommandValidationInput,
): CommandDiagnostic[] {
  const diagnostics: CommandDiagnostic[] = [];
  const manifestIds = new Set<string>();
  for (const entry of input.manifest) {
    if (manifestIds.has(entry.id)) {
      diagnostics.push({
        code: "duplicate-command-id",
        id: entry.id,
        message: `Manifest command "${entry.id}" appears more than once.`,
      });
      continue;
    }
    manifestIds.add(entry.id);
  }
  const declared = new Set<string>();

  for (const declaration of input.declarations) {
    const id = declaration.id;
    if (declared.has(id)) {
      diagnostics.push({
        code: "duplicate-command-id",
        id,
        message: `Command "${id}" is declared more than once.`,
      });
    }
    declared.add(id);
    if (!manifestIds.has(id)) {
      diagnostics.push({
        code: "handler-without-manifest-id",
        id,
        message: `Command "${id}" has no manifest entry.`,
      });
    }
    if (!resolveIconName(declaration.icon)) {
      diagnostics.push({
        code: "unknown-icon",
        id,
        message: `Command "${id}" names an unknown icon "${declaration.icon}".`,
      });
    }
  }

  for (const id of manifestIds) {
    if (!declared.has(id)) {
      diagnostics.push({
        code: "manifest-id-without-handler",
        id,
        message: `Manifest command "${id}" has no handler declaration.`,
      });
    }
  }

  for (const binding of input.keybindings) {
    if (binding.command && !declared.has(binding.command)) {
      diagnostics.push({
        code: "unknown-keybinding-target",
        id: binding.command,
        message: `Keybinding "${binding.key}" targets undeclared command "${binding.command}".`,
      });
    }
  }

  for (const [id, key] of Object.entries(input.requiredDefaults ?? {})) {
    if (!declared.has(id)) {
      diagnostics.push({
        code: "required-default-without-declaration",
        id,
        message: `Required default keybinding "${key}" targets undeclared command "${id}".`,
      });
      continue;
    }
    if (!input.keybindings.some((b) => b.command === id && b.key === key)) {
      diagnostics.push({
        code: "missing-default-keybinding",
        id,
        message: `Command "${id}" is missing its required default keybinding "${key}".`,
      });
    }
  }

  return diagnostics;
}
