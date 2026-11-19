import { commandService } from "@workspace/commands";
import { invoke } from "@workspace/platform";

interface CreateBaseResult {
  path: string;
  name: string;
}

let registered = false;
let openCreated: ((path: string) => Promise<unknown>) | null = null;

/** The shell supplies the opener, keeping the feature independent of `shared/`. */
export function setBaseOpener(opener: (path: string) => Promise<unknown>): void {
  openCreated = opener;
}

/** Open a path through the shell-supplied opener (new items, row clicks). */
export function openBasePath(path: string): Promise<unknown> | undefined {
  return openCreated?.(path);
}

/** Registers `bases:create` once. Called from `app-shell/contributions.ts`. */
export function registerBasesCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand("bases:create", async () => {
    const created = await invoke<CreateBaseResult>("create_base", { parent: null });
    await openCreated?.(created.path);
  });
}
