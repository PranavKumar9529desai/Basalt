import { create } from "zustand";

interface CommandPaletteState {
  open: boolean;
  initialStepId: string | null;
  openPalette: (commandId?: string) => void;
  closePalette: () => void;
}

/** Open intent for the command palette, owned by the editor feature. */
export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  open: false,
  initialStepId: null,
  openPalette: (commandId) =>
    set({ open: true, initialStepId: commandId ?? null }),
  closePalette: () => set({ open: false, initialStepId: null }),
}));
