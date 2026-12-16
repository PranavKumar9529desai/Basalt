import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";

import type { PluginInfo } from "../types";

export const listPlugins = (): Promise<PluginInfo[]> =>
  getViewEndpoints().queries.list_plugins().then(expectSuccess);

export const setPluginEnabled = (
  id: string,
  enabled: boolean,
): Promise<PluginInfo[]> =>
  getViewEndpoints()
    .queries.set_plugin_enabled({ id, enabled })
    .then(expectSuccess);

export const runPluginCommand = (commandId: string): Promise<void> =>
  getViewEndpoints()
    .queries.run_plugin_command({ command_id: commandId })
    .then(expectSuccess);

export const dispatchPluginEvent = (
  event: string,
  payload: string,
): Promise<void> =>
  getViewEndpoints()
    .queries.dispatch_plugin_event({ event, payload })
    .then(expectSuccess);

export const pluginPromptResult = (
  promptId: number,
  value: string | null,
): Promise<void> =>
  getViewEndpoints()
    .queries.plugin_ui_prompt_result({ prompt_id: promptId, value })
    .then(expectSuccess);
