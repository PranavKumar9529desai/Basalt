import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { listTemplateNames } from "./lib/templateNames";

interface TemplateRecentsStore {
  recentTemplates: string[];
  recordRecent: (name: string) => void;
  clearRecents: () => void;
  setRecents: (names: string[]) => void;
  reset: () => void;
}

export const useTemplateRecentsStore = create<TemplateRecentsStore>()(
  subscribeWithSelector((set, get) => ({
    recentTemplates: [],
    recordRecent: (name: string) => {
      set((state) => {
        const filtered = state.recentTemplates.filter((n) => n !== name);
        return { recentTemplates: [name, ...filtered].slice(0, 10) };
      });
    },
    clearRecents: () => set({ recentTemplates: [] }),
    setRecents: (names: string[]) => set({ recentTemplates: [...names] }),
    reset: () => get().clearRecents(),
  })),
);

interface TemplatePickerStore {
  isOpen: boolean;
  /** Template file names from the template folder (sorted, e.g. `meeting.md`). */
  templates: string[];
  isLoading: boolean;
  error: string | null;
  open: () => void;
  close: () => void;
  reset: () => void;
}

export const useTemplatePickerStore = create<TemplatePickerStore>()((set) => {
  // Monotonic load sequence: open, close, and reset bump it, so a load
  // resolving after its cycle ended drops its result.
  let loadSeq = 0;
  return {
    isOpen: false,
    templates: [],
    isLoading: false,
    error: null,

    open: () => {
      const seq = ++loadSeq;
      set({ isOpen: true });
      void (async () => {
        set({ isLoading: true, error: null });
        try {
          const names = await listTemplateNames();
          if (seq !== loadSeq) return;
          const templates = rankTemplatesByRecents(
            names,
            useTemplateRecentsStore.getState().recentTemplates,
          );
          set({ templates, isLoading: false });
        } catch (err) {
          if (seq !== loadSeq) return;
          set({ isLoading: false, error: String(err) });
        }
      })();
    },
    close: () => {
      loadSeq++;
      set({ isOpen: false, isLoading: false });
    },
    reset: () => {
      loadSeq++;
      set({ isOpen: false, templates: [], isLoading: false, error: null });
    },
  };
});

/** Client-side, case-insensitive name filter — template folders are small. */
export function filterTemplates(templates: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return templates;
  return templates.filter((t) => t.toLowerCase().includes(q));
}

/** Orders templates with recent items first, followed by non-recent items alphabetically. */
export function rankTemplatesByRecents(
  names: readonly string[],
  recents: readonly string[],
): string[] {
  const recentSet = new Set(recents.filter((n) => names.includes(n)));
  return [
    ...recents.filter((n) => names.includes(n)),
    ...names.filter((n) => !recentSet.has(n)).sort((a, b) => a.localeCompare(b)),
  ];
}
