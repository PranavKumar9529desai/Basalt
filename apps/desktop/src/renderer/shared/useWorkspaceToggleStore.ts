import { create } from "zustand";
import { triggerWorkspaceSave } from "./workspacePersistence";

interface WorkspaceToggleState {
  sets: Record<string, string[]>;
  has: (namespace: string, id: string) => boolean;
  toggle: (namespace: string, id: string) => void;
  add: (namespace: string, id: string) => void;
  remove: (namespace: string, id: string) => void;
  set: (namespace: string, ids: string[]) => void;
  get: (namespace: string) => string[];
  initFromSnapshot: (snapshot?: Partial<Record<string, string[]>>) => void;
}

export const useWorkspaceToggleStore = create<WorkspaceToggleState>()((set, get) => ({
  sets: {},
  has: (namespace, id) => (get().sets[namespace] ?? []).includes(id),
  toggle: (namespace, id) => {
    const current = get().sets[namespace] ?? [];
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    set((state) => ({
      sets: { ...state.sets, [namespace]: next },
    }));
    triggerWorkspaceSave();
  },
  add: (namespace, id) => {
    const current = get().sets[namespace] ?? [];
    if (current.includes(id)) return;
    set((state) => ({
      sets: { ...state.sets, [namespace]: [...current, id] },
    }));
    triggerWorkspaceSave();
  },
  remove: (namespace, id) => {
    const current = get().sets[namespace] ?? [];
    if (!current.includes(id)) return;
    set((state) => ({
      sets: { ...state.sets, [namespace]: current.filter((item) => item !== id) },
    }));
    triggerWorkspaceSave();
  },
  set: (namespace, ids) => {
    set((state) => ({
      sets: { ...state.sets, [namespace]: [...new Set(ids)] },
    }));
    triggerWorkspaceSave();
  },
  get: (namespace) => get().sets[namespace] ?? [],
  initFromSnapshot: (snapshot) => {
    if (!snapshot) return;
    const defined: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(snapshot)) {
      if (Array.isArray(value)) {
        defined[key] = [...value];
      }
    }
    set((state) => ({
      sets: { ...state.sets, ...defined },
    }));
  },
}));

const EMPTY_ARRAY: string[] = [];

export function useWorkspaceToggle(namespace: string) {
  const items = useWorkspaceToggleStore((s) => s.sets[namespace] ?? EMPTY_ARRAY);
  const toggle = (id: string) => useWorkspaceToggleStore.getState().toggle(namespace, id);
  const has = (id: string) => (useWorkspaceToggleStore.getState().sets[namespace] ?? EMPTY_ARRAY).includes(id);

  return { items, has, toggle };
}
