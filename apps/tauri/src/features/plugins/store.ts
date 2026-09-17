import { create } from "zustand";

import { listPlugins, runPluginCommand, setPluginEnabled } from "./lib/api";
import type { PluginInfo } from "./types";

interface PluginsStore {
  plugins: PluginInfo[];
  isLoading: boolean;
  error: string | null;

  loadPlugins: () => Promise<void>;
  togglePlugin: (id: string, enabled: boolean) => Promise<void>;
  runCommand: (commandId: string) => Promise<void>;
}

export const usePluginsStore = create<PluginsStore>()((set) => ({
  plugins: [],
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
}));
