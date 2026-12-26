import { createSignalStore, type SignalStore } from "@workspace/utils/pure";
import type { TemplatePorts } from "./lib/templatePorts";
import {
  createTemplatePickerState,
  createTemplateRecentsState,
  type TemplatePickerSnapshot,
} from "./lib/templateRuntime";

export { filterTemplates, rankTemplatesByRecents } from "./lib/templateRuntime";

export interface TemplateRecentsState {
  recentTemplates: string[];
  recordRecent: (name: string) => void;
  clearRecents: () => void;
  setRecents: (names: string[]) => void;
  reset: () => void;
}

export type TemplateRecentsStore = SignalStore<TemplateRecentsState>;

export interface TemplatePickerState extends TemplatePickerSnapshot {
  open: () => void;
  close: () => void;
  reset: () => void;
}

export type TemplatePickerStore = SignalStore<TemplatePickerState>;

export interface TemplatesPresentation {
  readonly recents: TemplateRecentsStore;
  readonly picker: TemplatePickerStore;
  configurePorts(ports: TemplatePorts | null): void;
  listTemplateNames(): Promise<string[]>;
  readTemplate(name: string): Promise<string>;
  reset(): void;
  dispose(): void;
}

export function createTemplatesPresentation(
  initialPorts: TemplatePorts | null = null,
): TemplatesPresentation {
  let ports = initialPorts;
  const requirePorts = (): TemplatePorts => {
    if (!ports) throw new Error("Template ports are not configured.");
    return ports;
  };

  const recents = createSignalStore<TemplateRecentsState>((set, get) => {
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
  });

  const picker = createSignalStore<TemplatePickerState>((set, get) => {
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
        listTemplateNames: () => requirePorts().listTemplateNames(),
        getRecentTemplates: () =>
          recents.getState().recentTemplates,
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

  return {
    recents,
    picker,
    configurePorts(next): void {
      ports = next;
    },
    listTemplateNames(): Promise<string[]> {
      return requirePorts().listTemplateNames();
    },
    readTemplate(name: string): Promise<string> {
      return requirePorts().readTemplate(name);
    },
    reset(): void {
      recents.getState().reset();
      picker.getState().reset();
    },
    dispose(): void {
      recents.getState().reset();
      picker.getState().reset();
    },
  };
}
