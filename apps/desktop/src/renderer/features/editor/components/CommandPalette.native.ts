import type { KeybindingService } from "@workspace/keybindings/pure";

import { CommandPaletteController } from "../lib/commandPaletteController";
import type { CommandPaletteStore } from "../store/commandPaletteStore";

export interface MountCommandPaletteOptions {
  keybindingService: KeybindingService;
  store: CommandPaletteStore;
}

export interface CommandPaletteHandle {
  destroy(): void;
}

export function mountCommandPalette(
  options: MountCommandPaletteOptions,
): CommandPaletteHandle {
  const keybindingService = options.keybindingService;
  const store = options.store;
  let controller: CommandPaletteController | null = null;
  let destroyed = false;

  const createController = (): void => {
    if (destroyed || controller) return;
    controller = new CommandPaletteController({ keybindingService, store });
  };

  const destroyController = (): void => {
    const current = controller;
    controller = null;
    current?.destroy();
  };

  const sync = (): void => {
    if (destroyed) return;
    if (store.getState().open) createController();
    else destroyController();
  };

  const unsubscribe = store.subscribe(() => sync());
  sync();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      destroyController();
    },
  };
}
