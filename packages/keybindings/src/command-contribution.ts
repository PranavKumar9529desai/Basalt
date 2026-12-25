import {
  declareCommands,
  defineCommands,
  REQUIRED_DEFAULT_KEYBINDINGS,
  type CommandDeclaration,
  type CommandDeclarationServices,
  type CommandMetadata,
} from "@workspace/commands/pure";
import { DisposableStore, type IDisposable } from "@workspace/utils/pure";
import { commandDeclarationServices } from "./command-declaration-services";

/** Stable owner id format shared by the shell and feature contributions. */
export function featureOwnerId(id: string): string {
  return `feature:${id}`;
}

export class CommandContributionCollisionError extends Error {
  readonly code = "command-contribution-collision";

  constructor(
    readonly id: string,
    readonly owners: readonly [string, string],
  ) {
    super(`Command "${id}" is already declared by "${owners[1]}"; "${owners[0]}" cannot declare it.`);
    this.name = "CommandContributionCollisionError";
  }
}

/**
 * Owner-scoped command registration seam. Features and the shell both apply
 * their declarations here, so a command's metadata, action and keybinding are
 * registered and disposed as one contribution.
 */
export interface CommandContributionHostOptions {
  readonly services?: CommandDeclarationServices;
}

export class CommandContributionHost {
  private readonly entries = new Map<string, DisposableStore>();
  private readonly owners = new Map<string, string>();
  private readonly defaultServices: CommandDeclarationServices;

  constructor(options: CommandContributionHostOptions = {}) {
    this.defaultServices = options.services ?? commandDeclarationServices;
  }

  apply(
    ownerId: string,
    declarations: readonly CommandDeclaration[],
    options: {
      manifest?: readonly CommandMetadata[];
      requiredDefaults?: Readonly<Record<string, string>>;
      services?: CommandDeclarationServices;
    } = {},
  ): IDisposable {
    for (const declaration of declarations) {
      const existing = this.owners.get(declaration.id);
      if (existing && existing !== ownerId) {
        throw new CommandContributionCollisionError(declaration.id, [
          existing,
          ownerId,
        ]);
      }
    }

    this.release(ownerId);
    const services = options.services ?? this.defaultServices;
    const store = new DisposableStore();
    store.add(
      options.manifest
        ? declareCommands(declarations, services, {
            manifest: options.manifest,
            requiredDefaults:
              options.requiredDefaults ?? REQUIRED_DEFAULT_KEYBINDINGS,
          })
        : defineCommands(declarations, services),
    );
    this.entries.set(ownerId, store);
    for (const declaration of declarations) {
      this.owners.set(declaration.id, ownerId);
    }
    return { dispose: () => this.release(ownerId) };
  }

  ownerOf(commandId: string): string | undefined {
    return this.owners.get(commandId);
  }

  dispose(): void {
    for (const ownerId of Array.from(this.entries.keys())) {
      this.release(ownerId);
    }
  }

  private release(ownerId: string): void {
    const entry = this.entries.get(ownerId);
    if (!entry) return;
    this.entries.delete(ownerId);
    for (const [id, owner] of this.owners) {
      if (owner === ownerId) this.owners.delete(id);
    }
    entry.dispose();
  }
}

export function createCommandContributionHost(
  options?: CommandContributionHostOptions,
): CommandContributionHost {
  return new CommandContributionHost(options);
}

/**
 * Legacy process-wide singleton retained solely for unowned callers outside
 * ticket #623. Prefer `createCommandContributionHost()`.
 */
export const commandContributionHost = new CommandContributionHost();
