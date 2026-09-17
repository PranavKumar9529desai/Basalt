import { create } from "zustand";

import { listPlugins, runPluginCommand, setPluginEnabled } from "./lib/api";
import type { PluginInfo } from "./types";

export interface PluginNoticeItem {
  id: string;
  message: string;
}

interface PluginsStore {
  plugins: PluginInfo[];
  notices: PluginNoticeItem[];
  isLoading: boolean;
  error: string | null;

  loadPlugins: () => Promise<void>;
  togglePlugin: (id: string, enabled: boolean) => Promise<void>;
  runCommand: (commandId: string) => Promise<void>;
  addNotice: (message: string, timeoutMs?: number | null) => void;
  removeNotice: (id: string) => void;
}

let noticeCounter = 0;

export const usePluginsStore = create<PluginsStore>()((set) => ({
  plugins: [],
  notices: [],
  isLoading: false,
  error: null,

  loadPlugins: async () => {
    set({ isLoading: true, error: null });
    try {
      const plugins = await listPlugins();
      set({ plugins, isLoading: false });
    } catch (err) {
      console.error("[plugins] list_plugins error:", err);
      set({ isLoading: false, error: "Failed to load plugins." });
    }
  },

  togglePlugin: async (id, enabled) => {
    try {
      const plugins = await setPluginEnabled(id, enabled);
      set({ plugins });
    } catch (err) {
      console.error("[plugins] set_plugin_enabled error:", err);
      set({ error: "Failed to toggle plugin." });
    }
  },

  runCommand: async (commandId) => {
    try {
      await runPluginCommand(commandId);
    } catch (err) {
      console.error("[plugins] run_plugin_command error:", err);
      set({ error: "Failed to run plugin command." });
    }
  },

  addNotice: (message, timeoutMs) => {
    let shouldSchedule = false;
    let newId = "";
    const duration = timeoutMs ?? 3000;

    set((state) => {
      // Deduplicate if identical message is already actively shown
      if (state.notices.some((n) => n.message === message)) {
        return state;
      }
      newId = `notice-${++noticeCounter}-${Date.now()}`;
      shouldSchedule = true;
      return {
        notices: [...state.notices, { id: newId, message }],
      };
    });

    if (shouldSchedule && newId) {
      setTimeout(() => {
        set((state) => ({
          notices: state.notices.filter((n) => n.id !== newId),
        }));
      }, duration);
    }
  },

  removeNotice: (id) => {
    set((state) => ({
      notices: state.notices.filter((n) => n.id !== id),
    }));
  },
}));
