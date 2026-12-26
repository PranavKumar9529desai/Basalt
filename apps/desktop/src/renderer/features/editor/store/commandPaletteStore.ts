import { createSignalStore, type SignalStore } from "@workspace/utils/pure";

export interface CommandPaletteState {
  open: boolean;
  initialStepId: string | null;
  openPalette: (commandId?: string) => void;
  closePalette: () => void;
}

export type CommandPaletteStore = SignalStore<CommandPaletteState>;

/** Open intent for the command palette, owned by the host presentation. */
export function createCommandPaletteStore(): CommandPaletteStore {
  return createSignalStore<CommandPaletteState>((set) => ({
    open: false,
    initialStepId: null,
    openPalette: (commandId) =>
      set({ open: true, initialStepId: commandId ?? null }),
    closePalette: () => set({ open: false, initialStepId: null }),
  }));
}
