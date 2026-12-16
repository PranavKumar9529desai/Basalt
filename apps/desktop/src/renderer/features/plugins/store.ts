import { create } from "zustand";
import { pluginPromptResult } from "./lib/api";
import type { PluginModalPayload, PluginPromptPayload } from "./types";

interface PluginNoticeItem {
  id: string;
  message: string;
}

/**
 * Ephemeral plugin UI state (notices, active modal, pending prompt).
 * Registry state (plugins, ribbon, status bar, editor extensions) lives on
 * `App.plugins` (`PluginHostClient`).
 */
interface PluginsStore {
  notices: PluginNoticeItem[];
  activeModal: PluginModalPayload | null;
  pendingPrompt: PluginPromptPayload | null;

  addNotice: (message: string, timeoutMs?: number | null) => void;
  removeNotice: (id: string) => void;
  openModal: (modal: PluginModalPayload) => void;
  closeModal: () => void;
  openPrompt: (prompt: PluginPromptPayload) => void;
  resolvePrompt: (promptId: number, value: string | null) => Promise<void>;
  /** Clear ephemeral UI state on vault teardown. */
  reset: () => void;
}

let noticeCounter = 0;

export const usePluginsStore = create<PluginsStore>()((set, get) => ({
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
    setTimeout(() => {
      set((state) => ({
        notices: state.notices.filter((n) => n.id !== id),
      }));
    }, delay);
  },

  removeNotice: (id) => {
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
      await pluginPromptResult(promptId, value);
    } catch (err) {
      console.error("[plugins] pluginPromptResult error:", err);
    }
  },

  reset: () => {
    set({
      notices: [],
      activeModal: null,
      pendingPrompt: null,
    });
  },
}));
