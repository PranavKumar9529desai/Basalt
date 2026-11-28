import { expectSuccess, queries } from "@workspace/platform";

import type { PluginInfo } from "../types";

export const listPlugins = (): Promise<PluginInfo[]> =>
  queries.list_plugins().then(expectSuccess);

export const setPluginEnabled = (
  id: string,
  enabled: boolean,
): Promise<PluginInfo[]> =>
  queries.set_plugin_enabled({ id, enabled }).then(expectSuccess);

export const runPluginCommand = (commandId: string): Promise<void> =>
  queries.run_plugin_command({ command_id: commandId }).then(expectSuccess);

export const dispatchPluginEvent = (
  event: string,
  payload: string,
): Promise<void> =>
  queries.dispatch_plugin_event({ event, payload }).then(expectSuccess);

export const pluginPromptResult = (
  promptId: number,
  value: string | null,
): Promise<void> =>
  queries
    .plugin_ui_prompt_result({ prompt_id: promptId, value })
    .then(expectSuccess);
