import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { expectSuccess, queries } from "@workspace/platform";

let openCreated: ((path: string) => Promise<unknown>) | null = null;

/** The shell supplies the opener, keeping the feature independent of `shared/`. */
export function setBaseOpener(
  opener: (path: string) => Promise<unknown>,
): void {
  openCreated = opener;
}

export function openBasePath(path: string): Promise<unknown> | undefined {
  return openCreated?.(path);
}

/** Registers `bases:create` declaratively. Called from `app-shell/contributions.ts`. */
export function basesCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("bases:create", {
      available: () => true,
      action: async () => {
        const created = await queries
          .create_base({ parent: null })
          .then(expectSuccess);
        await openCreated?.(created.path);
      },
    }),
  ];
}
