import type { BasaltViewDescriptor } from "@workspace/app-api";
import {
  type CommandDeclaration,
  type CommandDeclarationServices,
  type CommandKeybinding,
  type CommandMetadata,
  type ContextSubmenuDefinition,
} from "@workspace/commands/pure";
import {
  createCommandContributionHost,
  type CommandContributionHost,
} from "@workspace/keybindings/pure";
import { DisposableStore, type IDisposable } from "@workspace/utils/pure";
import type { ViewDescriptor } from "@workspace/views/contracts";
import type { ViewRegistry } from "../app/ViewRegistry";

export type ContributionOwnerKind = "feature" | "plugin";

export interface ContributionOwner {
  readonly id: string;
  readonly kind: ContributionOwnerKind;
}

export function featureOwner(id: string): ContributionOwner {
  return { id, kind: "feature" };
}

export function pluginOwner(id: string): ContributionOwner {
  return { id, kind: "plugin" };
}

export interface Contributions {
  readonly commands?: readonly CommandDeclaration[];
  readonly views?: readonly (BasaltViewDescriptor | ViewDescriptor)[];
  readonly keybindings?: readonly CommandKeybinding[];
  readonly contextSubmenus?: readonly ContextSubmenuDefinition[];
  readonly manifest?: readonly CommandMetadata[];
}

export interface ContributionHostServices {
  readonly commands: CommandDeclarationServices;
  readonly views: Pick<ViewRegistry, "register">;
  readonly runPluginCommand: (ownerId: string, commandId: string) => void;
}

interface OwnerEntry {
  readonly store: DisposableStore;
  readonly commandIds: readonly string[];
  readonly viewIds: readonly string[];
}

function ownerKey(owner: ContributionOwner): string {
  return `${owner.kind}:${owner.id}`;
}

export class ContributionCollisionError extends Error {
  readonly code = "contribution-collision";
  readonly id: string;
  readonly owners: readonly [string, string];

  constructor(id: string, owners: readonly [string, string]) {
    super(
      `Contribution "${id}" is already declared by "${owners[1]}"; "${owners[0]}" cannot declare it.`,
    );
    this.name = "ContributionCollisionError";
    this.id = id;
    this.owners = owners;
  }
}

export class ContributionHost {
  private readonly entries = new Map<string, OwnerEntry>();
  private readonly commandOwners = new Map<string, ContributionOwner>();
  private readonly viewOwners = new Map<string, ContributionOwner>();
  private readonly commandContributions: CommandContributionHost;

  constructor(private readonly services: ContributionHostServices) {
    this.commandContributions = createCommandContributionHost({
      services: services.commands,
    });
  }

  dispose(): void {
    for (const key of Array.from(this.entries.keys())) {
      this.release(key);
    }
    this.commandContributions.dispose();
  }

  ownerOf(
    kind: "command" | "view",
    id: string,
  ): ContributionOwner | undefined {
    return (kind === "command" ? this.commandOwners : this.viewOwners).get(id);
  }

  apply(owner: ContributionOwner, contributions: Contributions): IDisposable {
    const key = ownerKey(owner);
    this.assertNoCollisions(key, contributions);
    this.release(key);

    const store = new DisposableStore();
    const declarations = new Map<string, CommandDeclaration>();
    const descriptors = new Map<string, BasaltViewDescriptor | ViewDescriptor>();
    try {
      for (const declaration of contributions.commands ?? []) {
        if (!declarations.has(declaration.id)) {
          declarations.set(
            declaration.id,
            owner.kind === "plugin"
              ? {
                  ...declaration,
                  action: () =>
                    this.services.runPluginCommand(owner.id, declaration.id),
                }
              : declaration,
          );
        }
      }
      const commands = [...declarations.values()];
      if (commands.length > 0) {
        store.add(
          this.commandContributions.apply(owner.id, commands, {
            manifest: contributions.manifest,
            services: this.services.commands,
          }),
        );
      }

      for (const descriptor of contributions.views ?? []) {
        if (!descriptors.has(descriptor.type)) {
          descriptors.set(descriptor.type, descriptor);
        }
      }
      const views = [...descriptors.values()];
      for (const descriptor of views) {
        store.add(this.services.views.register(descriptor));
      }
      for (const binding of contributions.keybindings ?? []) {
        store.add(this.services.commands.keybindings.register(binding));
      }
      for (const submenu of contributions.contextSubmenus ?? []) {
        store.add(this.services.commands.service.registerContextSubmenu(submenu));
      }
    } catch (error) {
      store.dispose();
      throw error;
    }

    for (const id of declarations.keys()) this.commandOwners.set(id, owner);
    for (const id of descriptors.keys()) this.viewOwners.set(id, owner);

    const entry: OwnerEntry = {
      store,
      commandIds: [...declarations.keys()],
      viewIds: [...descriptors.keys()],
    };
    this.entries.set(key, entry);
    return {
      dispose: () => {
        if (this.entries.get(key) !== entry) return;
        this.release(key);
        store.dispose();
      },
    };
  }

  private assertNoCollisions(
    key: string,
    contributions: Contributions,
  ): void {
    for (const declaration of contributions.commands ?? []) {
      const existing = this.commandOwners.get(declaration.id);
      if (existing && ownerKey(existing) !== key) {
        throw new ContributionCollisionError(declaration.id, [
          key,
          ownerKey(existing),
        ]);
      }
    }
    for (const descriptor of contributions.views ?? []) {
      const existing = this.viewOwners.get(descriptor.type);
      if (existing && ownerKey(existing) !== key) {
        throw new ContributionCollisionError(descriptor.type, [
          key,
          ownerKey(existing),
        ]);
      }
    }
  }

  private release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    for (const id of entry.commandIds) {
      const owner = this.commandOwners.get(id);
      if (owner && ownerKey(owner) === key) this.commandOwners.delete(id);
    }
    for (const id of entry.viewIds) {
      const owner = this.viewOwners.get(id);
      if (owner && ownerKey(owner) === key) this.viewOwners.delete(id);
    }
    entry.store.dispose();
  }
}
