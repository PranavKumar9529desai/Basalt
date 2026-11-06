/**
 * Publish-once vault UI store.
 *
 * `viewRegistry` mounts dock views without props, so the vault controller,
 * mutations bag, and selection have to reach them somehow. Previously that was
 * a monolithic `AppContext` object: one identity change re-rendered every view.
 *
 * Here the shell publishes the instances exactly once (they are rebuilt only
 * when their own inputs change) and each view subscribes to the slice it
 * actually reads, so a selection change never invalidates the properties panel
 * and vice versa.
 *
 * The shell owns writing; views own reading.
 */
import { create } from "zustand";
import { shallow } from "zustand/shallow";
import type { UseVaultControllerReturn } from "../hooks/useVaultController";
import type { UseVaultMutationsReturn } from "../hooks/useVaultMutations";
import type { VaultSelectionApi } from "../hooks/useVaultSelection";

export interface VaultUiState {
  /** Absolute path of the active vault; the shell publishes it on switch. */
  vaultPath: string | null;
  controller: UseVaultControllerReturn | null;
  mutations: UseVaultMutationsReturn | null;
  selection: VaultSelectionApi | null;
  publish: (next: {
    vaultPath: string;
    controller: UseVaultControllerReturn;
    mutations: UseVaultMutationsReturn;
    selection: VaultSelectionApi;
  }) => void;
  clear: () => void;
}

const EMPTY: Pick<
  VaultUiState,
  "vaultPath" | "controller" | "mutations" | "selection"
> = {
  vaultPath: null,
  controller: null,
  mutations: null,
  selection: null,
};

export const useVaultUiStore = create<VaultUiState>((set) => ({
  ...EMPTY,

  publish: (next) =>
    set((state) => {
      // Compare one level deep: producers return fresh literals every render,
      // and republishing identical members re-arms the effects views close over.
      if (
        state.vaultPath === next.vaultPath &&
        shallow(state.controller, next.controller) &&
        shallow(state.mutations, next.mutations) &&
        shallow(state.selection, next.selection)
      ) {
        return state;
      }
      return next;
    }),

  clear: () => set(EMPTY),
}));
