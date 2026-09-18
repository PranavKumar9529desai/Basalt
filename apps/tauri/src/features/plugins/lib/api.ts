import { invoke } from "@tauri-apps/api/core";

import type { PluginInfo } from "../types";

export const listPlugins = (): Promise<PluginInfo[]> =>
  invoke<PluginInfo[]>("list_plugins");

export const setPluginEnabled = (
  id: string,
  enabled: boolean,
): Promise<PluginInfo[]> =>
  invoke<PluginInfo[]>("set_plugin_enabled", { id, enabled });

export const runPluginCommand = (commandId: string): Promise<void> =>
  invoke<void>("run_plugin_command", { commandId });

export const dispatchPluginEvent = (
  event: string,
  payload: string,
): Promise<void> =>
  invoke<void>("dispatch_plugin_event", { event, payload });

export const pluginPromptResult = (
  promptId: number,
  value: string | null,
): Promise<void> =>
  invoke<void>("plugin_ui_prompt_result", { promptId, value });

