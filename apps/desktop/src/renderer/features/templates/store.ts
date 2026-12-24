import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { listTemplateNames } from "./lib/templateNames";
import {
  createTemplatePickerState,
  createTemplateRecentsState,
  type TemplatePickerSnapshot,
} from "./lib/templateRuntime";

export { filterTemplates, rankTemplatesByRecents } from "./lib/templateRuntime";

export interface TemplateRecentsStore {
  recentTemplates: string[];
  recordRecent: (name: string) => void;
  clearRecents: () => void;
  setRecents: (names: string[]) => void;
  reset: () => void;
}

/** Zustand adapter over the pure template recents state machine. */
export const useTemplateRecentsStore = create<TemplateRecentsStore>()(
  subscribeWithSelector((set, get) => {
    const state = createTemplateRecentsState({
      get: () => ({ recentTemplates: get().recentTemplates }),
      update: (snapshot) => set(snapshot),
    });
    return {
      recentTemplates: [],
      recordRecent: state.recordRecent,
      clearRecents: state.clearRecents,
      setRecents: state.setRecents,
      reset: state.reset,
    };
  }),
);

export interface TemplatePickerStore extends TemplatePickerSnapshot {
  open: () => void;
  close: () => void;
  reset: () => void;
}

/** Zustand adapter over the pure picker state machine (sequence fencing). */
export const useTemplatePickerStore = create<TemplatePickerStore>()((set, get) => {
  const state = createTemplatePickerState(
    {
      get: () => {
        const s = get();
        return {
          isOpen: s.isOpen,
          templates: s.templates,
          isLoading: s.isLoading,
          error: s.error,
        };
      },
      update: (patch) => set(patch),
    },
    {
      listTemplateNames,
      getRecentTemplates: () =>
        useTemplateRecentsStore.getState().recentTemplates,
    },
  );
  return {
    isOpen: false,
    templates: [],
    isLoading: false,
    error: null,
    open: state.open,
    close: state.close,
    reset: state.reset,
  };
});
