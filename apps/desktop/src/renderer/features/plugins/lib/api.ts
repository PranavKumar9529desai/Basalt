import { invoke } from "@workspace/platform";

import type { PluginInfo } from "../types";

export const listPlugins = (): Promise<PluginInfo[]> =>
  invoke("list_plugins");

export const setPluginEnabled = (
  id: string,
  enabled: boolean,
): Promise<PluginInfo[]> =>
  invoke("set_plugin_enabled", { id, enabled });

export const runPluginCommand = (commandId: string): Promise<void> =>
  invoke("run_plugin_command", { command_id: commandId });

export const dispatchPluginEvent = (
  event: string,
  payload: string,
): Promise<void> => invoke("dispatch_plugin_event", { event, payload });

export const pluginPromptResult = (
  promptId: number,
  value: string | null,
): Promise<void> =>
  invoke("plugin_ui_prompt_result", { prompt_id: promptId, value });
