import { createVanillaStore } from "@workspace/ui/components/vanillaStore";

interface CommandPaletteState {
  open: boolean;
  initialStepId: string | null;
  openPalette: (commandId?: string) => void;
  closePalette: () => void;
}

/** Open intent for the command palette, owned by the editor feature. */
export const useCommandPaletteStore = createVanillaStore<CommandPaletteState>(
  (set) => ({
    open: false,
    initialStepId: null,
    openPalette: (commandId) =>
      set({ open: true, initialStepId: commandId ?? null }),
    closePalette: () => set({ open: false, initialStepId: null }),
  }),
);
