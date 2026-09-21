import { create } from "zustand";

import {
  listPlugins,
  pluginPromptResult,
  runPluginCommand,
  setPluginEnabled,
} from "./lib/api";
import type {
  PluginEditorExtensionRegistration,
  PluginInfo,
  PluginModalPayload,
  PluginPromptPayload,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
} from "./types";

export interface PluginNoticeItem {
  id: string;
  message: string;
}

interface PluginsStore {
  plugins: PluginInfo[];
  notices: PluginNoticeItem[];
  statusBarItems: Record<string, PluginStatusBarRegistration>;
  ribbonItems: PluginRibbonRegistration[];
  editorExtensions: PluginEditorExtensionRegistration[];
  activeModal: PluginModalPayload | null;
  pendingPrompt: PluginPromptPayload | null;
  isLoading: boolean;
  error: string | null;

  loadPlugins: () => Promise<void>;
  togglePlugin: (id: string, enabled: boolean) => Promise<void>;
  runCommand: (commandId: string) => Promise<void>;
  addNotice: (message: string, timeoutMs?: number | null) => void;
  removeNotice: (id: string) => void;
  setStatusBarItem: (item: PluginStatusBarRegistration) => void;
  removeStatusBarItem: (pluginId: string) => void;
  addRibbonItem: (item: PluginRibbonRegistration) => void;
  removeRibbonItem: (pluginId: string, commandId: string) => void;
  addEditorExtension: (registration: PluginEditorExtensionRegistration) => void;
  removeEditorExtensions: (pluginId: string) => void;
  openModal: (modal: PluginModalPayload) => void;
  closeModal: () => void;
  openPrompt: (prompt: PluginPromptPayload) => void;
  resolvePrompt: (promptId: number, value: string | null) => Promise<void>;
  cleanupInactivePlugins: (activePluginIds: Set<string>) => void;
}

let noticeCounter = 0;

export const usePluginsStore = create<PluginsStore>()((set) => ({
  plugins: [],
  notices: [],
  statusBarItems: {},
  ribbonItems: [],
  editorExtensions: [],
  activeModal: null,
  pendingPrompt: null,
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

  setStatusBarItem: (item) => {
    set((state) => ({
      statusBarItems: {
        ...state.statusBarItems,
        [item.pluginId]: item,
      },
    }));
  },

  removeStatusBarItem: (pluginId) => {
    set((state) => {
      if (!state.statusBarItems[pluginId]) return state;
      const copy = { ...state.statusBarItems };
      delete copy[pluginId];
      return { statusBarItems: copy };
    });
  },

  addRibbonItem: (item) => {
    set((state) => {
      const exists = state.ribbonItems.some(
        (r) => r.pluginId === item.pluginId && r.commandId === item.commandId,
      );
      if (exists) {
        return {
          ribbonItems: state.ribbonItems.map((r) =>
            r.pluginId === item.pluginId && r.commandId === item.commandId
              ? item
              : r,
          ),
        };
      }
      return { ribbonItems: [...state.ribbonItems, item] };
    });
  },

  removeRibbonItem: (pluginId, commandId) => {
    set((state) => ({
      ribbonItems: state.ribbonItems.filter(
        (r) => !(r.pluginId === pluginId && r.commandId === commandId),
      ),
    }));
  },

  addEditorExtension: (registration) => {
    set((state) => ({
      editorExtensions: [...state.editorExtensions, registration],
    }));
  },

  removeEditorExtensions: (pluginId) => {
    set((state) => ({
      editorExtensions: state.editorExtensions.filter(
        (e) => e.pluginId !== pluginId,
      ),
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
    set({ pendingPrompt: null });
    try {
      await pluginPromptResult(promptId, value);
    } catch (err) {
      console.error("[plugins] plugin_ui_prompt_result error:", err);
    }
  },

  cleanupInactivePlugins: (activePluginIds) => {
    set((state) => {
      const filteredStatus = Object.fromEntries(
        Object.entries(state.statusBarItems).filter(([pluginId]) =>
          activePluginIds.has(pluginId),
        ),
      );
      const filteredRibbon = state.ribbonItems.filter((r) =>
        activePluginIds.has(r.pluginId),
      );
      const filteredEditorExts = state.editorExtensions.filter((e) =>
        activePluginIds.has(e.pluginId),
      );
      return {
        statusBarItems: filteredStatus,
        ribbonItems: filteredRibbon,
        editorExtensions: filteredEditorExts,
      };
    });
  },
}));
