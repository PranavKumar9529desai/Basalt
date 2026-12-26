import { createSignalStore, type SignalStore } from "@workspace/utils/pure";
import type { PluginModalPayload, PluginPromptPayload } from "./types";

interface PluginNoticeItem {
  id: string;
  message: string;
}

export interface PluginsState {
  notices: PluginNoticeItem[];
  activeModal: PluginModalPayload | null;
  pendingPrompt: PluginPromptPayload | null;

  addNotice: (message: string, timeoutMs?: number | null) => void;
  removeNotice: (id: string) => void;
  openModal: (modal: PluginModalPayload) => void;
  closeModal: () => void;
  openPrompt: (prompt: PluginPromptPayload) => void;
  resolvePrompt: (promptId: number, value: string | null) => Promise<void>;
  reset: () => void;
}

export interface PluginsStoreDeps {
  resolvePromptResult?: (promptId: number, value: string | null) => Promise<void>;
}

export type PluginsStore = SignalStore<PluginsState>;

export function createPluginsStore(
  deps: PluginsStoreDeps = {},
): PluginsStore {
  let noticeCounter = 0;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const clearTimers = (): void => {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
  const store = createSignalStore<PluginsState>((set, get) => ({
    notices: [],
    activeModal: null,
    pendingPrompt: null,

    addNotice: (message, timeoutMs) => {
      if (get().notices.some((n) => n.message === message)) return;
      const id = `notice-${++noticeCounter}`;
      set((state) => ({
        notices: [...state.notices, { id, message }],
      }));
      const delay = timeoutMs ?? 3000;
      const timer = setTimeout(() => {
        timers.delete(id);
        set((state) => ({
          notices: state.notices.filter((n) => n.id !== id),
        }));
      }, delay);
      timers.set(id, timer);
    },

    removeNotice: (id) => {
      const timer = timers.get(id);
      if (timer) {
        clearTimeout(timer);
        timers.delete(id);
      }
      set((state) => ({
        notices: state.notices.filter((n) => n.id !== id),
      }));
    },

    openModal: (modal) => {
      set({ activeModal: modal });
    },

    closeModal: () => {
      set({ activeModal: null });
    },

    openPrompt: (prompt) => {
      set({ pendingPrompt: prompt });
    },

    resolvePrompt: async (promptId, value) => {
      if (get().pendingPrompt?.id === promptId) {
        set({ pendingPrompt: null });
      }
      try {
        await deps.resolvePromptResult?.(promptId, value);
      } catch (err) {
        console.error("[plugins] pluginPromptResult error:", err);
      }
    },

    reset: () => {
      clearTimers();
      set({
        notices: [],
        activeModal: null,
        pendingPrompt: null,
      });
    },
  }));
  return store;
}
