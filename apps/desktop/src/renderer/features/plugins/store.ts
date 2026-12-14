import { create } from "zustand";

import { listPlugins, pluginPromptResult, setPluginEnabled } from "./lib/api";
import {
  emptyPluginRegistry,
  withEditorExtension,
  withInactivePluginsRemoved,
  withPlugins,
  withRibbonItem,
  withStatusBarItem,
  withoutEditorExtensions,
  withoutRibbonItem,
  withoutStatusBarItem,
  type PluginRegistrySnapshot,
} from "./lib/registry";
import type {
  PluginEditorExtensionRegistration,
  PluginInfo,
  PluginModalPayload,
  PluginPromptPayload,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
} from "./types";

interface PluginNoticeItem {
  id: string;
  message: string;
}

/**
 * Ephemeral plugin UI state (notices, modal, prompt), plus a forwarded
 * registry snapshot for subscribers that read plugin contributions here.
 * `App.plugins` (`PluginHostClient`) holds the canonical registry snapshot.
 */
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
  /** Clear ephemeral UI state and the forwarded registry snapshot. */
  reset: () => void;
}

let noticeCounter = 0;
let resetEpoch = 0;

function registrySnapshot(
  state: Pick<
    PluginsStore,
    "plugins" | "ribbonItems" | "statusBarItems" | "editorExtensions"
  >,
): PluginRegistrySnapshot {
  return {
    plugins: state.plugins,
    ribbonItems: state.ribbonItems,
    statusBarItems: state.statusBarItems,
    editorExtensions: state.editorExtensions,
  };
}

const initialRegistry = emptyPluginRegistry();

export const usePluginsStore = create<PluginsStore>()((set, get) => ({
  plugins: initialRegistry.plugins,
  notices: [],
  statusBarItems: initialRegistry.statusBarItems,
  ribbonItems: initialRegistry.ribbonItems,
  editorExtensions: initialRegistry.editorExtensions,
  activeModal: null,
  pendingPrompt: null,
  isLoading: false,
  error: null,

  loadPlugins: async () => {
    const epoch = resetEpoch;
    set({ isLoading: true, error: null });
    try {
      const plugins = await listPlugins();
      if (epoch !== resetEpoch) return;
      set({
        plugins: withPlugins(registrySnapshot(get()), plugins).plugins,
        isLoading: false,
      });
    } catch (err) {
      if (epoch !== resetEpoch) return;
      console.error("[plugins] list_plugins error:", err);
      set({ isLoading: false, error: "Failed to load plugins." });
    }
  },

  togglePlugin: async (id, enabled) => {
    const epoch = resetEpoch;
    try {
      const plugins = await setPluginEnabled(id, enabled);
      if (epoch !== resetEpoch) return;
      set({
        plugins: withPlugins(registrySnapshot(get()), plugins).plugins,
      });
    } catch (err) {
      if (epoch !== resetEpoch) return;
      console.error("[plugins] set_plugin_enabled error:", err);
      set({ error: "Failed to toggle plugin." });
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
    set({
      statusBarItems: withStatusBarItem(registrySnapshot(get()), item)
        .statusBarItems,
    });
  },

  removeStatusBarItem: (pluginId) => {
    const current = registrySnapshot(get());
    const next = withoutStatusBarItem(current, pluginId);
    if (next === current) return;
    set({ statusBarItems: next.statusBarItems });
  },

  addRibbonItem: (item) => {
    set({
      ribbonItems: withRibbonItem(registrySnapshot(get()), item).ribbonItems,
    });
  },

  removeRibbonItem: (pluginId, commandId) => {
    const current = registrySnapshot(get());
    const next = withoutRibbonItem(current, pluginId, commandId);
    if (next === current) return;
    set({ ribbonItems: next.ribbonItems });
  },

  addEditorExtension: (registration) => {
    set({
      editorExtensions: withEditorExtension(
        registrySnapshot(get()),
        registration,
      ).editorExtensions,
    });
  },

  removeEditorExtensions: (pluginId) => {
    const current = registrySnapshot(get());
    const next = withoutEditorExtensions(current, pluginId);
    if (next === current) return;
    set({ editorExtensions: next.editorExtensions });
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
    set((state) =>
      state.pendingPrompt?.id === promptId ? { pendingPrompt: null } : state,
    );
    try {
      await pluginPromptResult(promptId, value);
    } catch (err) {
      console.error("[plugins] plugin_ui_prompt_result error:", err);
    }
  },

  cleanupInactivePlugins: (activePluginIds) => {
    const current = registrySnapshot(get());
    const next = withInactivePluginsRemoved(current, activePluginIds);
    if (next === current) return;
    set({
      statusBarItems: next.statusBarItems,
      ribbonItems: next.ribbonItems,
      editorExtensions: next.editorExtensions,
    });
  },

  reset: () => {
    resetEpoch += 1;
    const cleared = emptyPluginRegistry();
    set({
      plugins: cleared.plugins,
      notices: [],
      statusBarItems: cleared.statusBarItems,
      ribbonItems: cleared.ribbonItems,
      editorExtensions: cleared.editorExtensions,
      activeModal: null,
      pendingPrompt: null,
      isLoading: false,
      error: null,
    });
  },
}));
