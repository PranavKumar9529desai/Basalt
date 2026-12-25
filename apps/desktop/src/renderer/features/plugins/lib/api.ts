import type { PluginInfo } from "../types";
import { getPluginHostClient } from "./pluginClientRef";

function requireClient() {
  const client = getPluginHostClient();
  if (!client) throw new Error("Plugin host client is not bound.");
  return client;
}

export const listPlugins = (): Promise<PluginInfo[]> => {
  const client = requireClient();
  if (client.list) return client.list();
  return client.loadPlugins();
};

export const setPluginEnabled = (
  id: string,
  enabled: boolean,
): Promise<PluginInfo[]> => requireClient().setEnabled(id, enabled);

export const runPluginCommand = async (commandId: string): Promise<void> => {
  const client = requireClient();
  if (!client.runCommand) throw new Error("Plugin host client cannot run commands.");
  await client.runCommand(commandId);
};

export const dispatchPluginEvent = async (
  event: string,
  payload: string,
): Promise<void> => {
  const client = requireClient();
  if (!client.dispatchEvent) throw new Error("Plugin host client cannot dispatch events.");
  await client.dispatchEvent(event, payload);
};

export const pluginPromptResult = async (
  promptId: number,
  value: string | null,
): Promise<void> => {
  const client = requireClient();
  if (!client.promptResult) throw new Error("Plugin host client cannot resolve prompts.");
  await client.promptResult(promptId, value);
};
