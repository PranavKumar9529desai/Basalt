import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { listTemplateNames } from "./lib/templateNames";

interface TemplateRecentsStore {
  recentTemplates: string[];
  recordRecent: (name: string) => void;
  clearRecents: () => void;
  setRecents: (names: string[]) => void;
}

export const useTemplateRecentsStore = create<TemplateRecentsStore>()(
  subscribeWithSelector((set) => ({
    recentTemplates: [],
    recordRecent: (name: string) => {
      set((state) => {
        const filtered = state.recentTemplates.filter((n) => n !== name);
        return { recentTemplates: [name, ...filtered].slice(0, 10) };
      });
    },
    clearRecents: () => set({ recentTemplates: [] }),
    setRecents: (names: string[]) => set({ recentTemplates: [...names] }),
  })),
);

interface TemplatePickerStore {
  isOpen: boolean;
  /** Template file names from the template folder (sorted, e.g. `meeting.md`). */
  templates: string[];
  query: string;
  selectedIndex: number;
  isLoading: boolean;
  error: string | null;
  open: () => void;
  close: () => void;
  setQuery: (query: string) => void;
  selectNext: () => void;
  selectPrev: () => void;
}

export const useTemplatePickerStore = create<TemplatePickerStore>()(
  (set, get) => ({
    isOpen: false,
    templates: [],
    query: "",
    selectedIndex: 0,
    isLoading: false,
    error: null,

    open: () => {
      set({ isOpen: true, query: "", selectedIndex: 0 });
      void (async () => {
        set({ isLoading: true, error: null });
        try {
          const names = await listTemplateNames();
          const templates = rankTemplatesByRecents(
            names,
            useTemplateRecentsStore.getState().recentTemplates,
          );
          set({ templates, isLoading: false });
        } catch (err) {
          set({ isLoading: false, error: String(err) });
        }
      })();
    },
    close: () => set({ isOpen: false }),
    setQuery: (query) => set({ query, selectedIndex: 0 }),
    selectNext: () => {
      const { templates, query, selectedIndex } = get();
      const count = filterTemplates(templates, query).length;
      if (count > 0) set({ selectedIndex: (selectedIndex + 1) % count });
    },
    selectPrev: () => {
      const { templates, query, selectedIndex } = get();
      const count = filterTemplates(templates, query).length;
      if (count > 0)
        set({ selectedIndex: (selectedIndex - 1 + count) % count });
    },
  }),
);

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
