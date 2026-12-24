import { listTemplateNames as defaultListTemplateNames } from "./templateNames";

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

export interface TemplateRecentsSnapshot {
  recentTemplates: string[];
}

export interface TemplateRecentsStatePort {
  get(): TemplateRecentsSnapshot;
  update(snapshot: TemplateRecentsSnapshot): void;
}

export interface TemplateRecentsState {
  getSnapshot(): TemplateRecentsSnapshot;
  recordRecent(name: string): void;
  clearRecents(): void;
  setRecents(names: string[]): void;
  reset(): void;
}

/** Pure recents state machine bound to a state port (zustand or memory). */
export function createTemplateRecentsState(
  port: TemplateRecentsStatePort,
): TemplateRecentsState {
  return {
    getSnapshot: () => port.get(),
    recordRecent: (name) => {
      const state = port.get();
      const filtered = state.recentTemplates.filter((n) => n !== name);
      port.update({ recentTemplates: [name, ...filtered].slice(0, 10) });
    },
    clearRecents: () => port.update({ recentTemplates: [] }),
    setRecents: (names) => port.update({ recentTemplates: [...names] }),
    reset: () => port.update({ recentTemplates: [] }),
  };
}

export interface TemplatePickerSnapshot {
  isOpen: boolean;
  /** Template file names from the template folder (sorted, e.g. `meeting.md`). */
  templates: string[];
  isLoading: boolean;
  error: string | null;
}

export interface TemplatePickerStatePort {
  get(): TemplatePickerSnapshot;
  update(patch: Partial<TemplatePickerSnapshot>): void;
}

export interface TemplatePickerDeps {
  listTemplateNames(): Promise<string[]>;
  getRecentTemplates(): readonly string[];
}

export interface TemplatePickerState {
  getSnapshot(): TemplatePickerSnapshot;
  open(): void;
  close(): void;
  reset(): void;
}

/**
 * Pure picker state machine with monotonic load-sequence fencing: open,
 * close, and reset bump the sequence so late loads drop their results.
 */
export function createTemplatePickerState(
  port: TemplatePickerStatePort,
  deps: TemplatePickerDeps,
): TemplatePickerState {
  let loadSeq = 0;
  return {
    getSnapshot: () => port.get(),
    open: () => {
      const seq = ++loadSeq;
      port.update({ isOpen: true });
      void (async () => {
        port.update({ isLoading: true, error: null });
        try {
          const names = await deps.listTemplateNames();
          if (seq !== loadSeq) return;
          const templates = rankTemplatesByRecents(
            names,
            deps.getRecentTemplates(),
          );
          port.update({ templates, isLoading: false });
        } catch (err) {
          if (seq !== loadSeq) return;
          port.update({ isLoading: false, error: String(err) });
        }
      })();
    },
    close: () => {
      loadSeq++;
      port.update({ isOpen: false, isLoading: false });
    },
    reset: () => {
      loadSeq++;
      port.update({
        isOpen: false,
        templates: [],
        isLoading: false,
        error: null,
      });
    },
  };
}

export interface TemplatesRuntimeController {
  getRecents(): readonly string[];
  recordRecent(name: string): void;
  clearRecents(): void;
  getPickerSnapshot(): TemplatePickerSnapshot;
  openPicker(): void;
  closePicker(): void;
  reset(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface TemplatesRuntimeDeps {
  listTemplateNames?: () => Promise<string[]>;
}

/**
 * Pure runtime controller over memory state ports. Both recents and picker
 * state machines are reused by the zustand store adapter.
 */
export function createTemplatesRuntimeController(
  deps: TemplatesRuntimeDeps = {},
): TemplatesRuntimeController {
  let disposed = false;
  let recentsSnapshot: TemplateRecentsSnapshot = { recentTemplates: [] };
  let pickerSnapshot: TemplatePickerSnapshot = {
    isOpen: false,
    templates: [],
    isLoading: false,
    error: null,
  };
  const listeners = new Set<() => void>();
  const publish = (): void => {
    if (disposed) return;
    for (const listener of listeners) listener();
  };
  const recents = createTemplateRecentsState({
    get: () => recentsSnapshot,
    update: (snapshot) => {
      if (disposed) return;
      recentsSnapshot = snapshot;
      publish();
    },
  });
  const picker = createTemplatePickerState(
    {
      get: () => pickerSnapshot,
      update: (patch) => {
        if (disposed) return;
        pickerSnapshot = { ...pickerSnapshot, ...patch };
        publish();
      },
    },
    {
      listTemplateNames:
        deps.listTemplateNames ?? (() => defaultListTemplateNames()),
      getRecentTemplates: () => recentsSnapshot.recentTemplates,
    },
  );

  return {
    getRecents: () => recentsSnapshot.recentTemplates,
    recordRecent: (name) => {
      if (!disposed) recents.recordRecent(name);
    },
    clearRecents: () => {
      if (!disposed) recents.clearRecents();
    },
    getPickerSnapshot: () => pickerSnapshot,
    openPicker: () => {
      if (!disposed) picker.open();
    },
    closePicker: () => {
      if (!disposed) picker.close();
    },
    reset: () => {
      if (disposed) return;
      recents.clearRecents();
      picker.reset();
    },
    subscribe: (listener) => {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => {
      if (disposed) return;
      listeners.clear();
      recents.clearRecents();
      picker.reset();
      disposed = true;
    },
  };
}
