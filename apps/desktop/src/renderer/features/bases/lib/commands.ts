import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { invoke } from "@workspace/platform";

interface CreateBaseResult {
  path: string;
  name: string;
}

let openCreated: ((path: string) => Promise<unknown>) | null = null;

export function setBaseOpener(opener: (path: string) => Promise<unknown>): void {
  openCreated = opener;
}

export function openBasePath(path: string): Promise<unknown> | undefined {
  return openCreated?.(path);
}

export function basesCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("bases:create", {
      available: () => true,
      action: async () => {
        const created = await invoke<CreateBaseResult>("create_base", {
          parent: null,
        });
        await openCreated?.(created.path);
      },
    }),
  ];
}
