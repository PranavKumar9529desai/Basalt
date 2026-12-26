// Lazy UI entry for the plugins feature.
import { pluginEventBus as pluginEventBusCore } from "./lib/pluginEventBus";
import * as pluginRegistry from "./lib/registry";
import * as pluginReconcile from "./lib/reconcile";

export const pluginEventBus = Object.freeze({
  on: (eventName: string, handler: (payload: unknown) => void) =>
    pluginEventBusCore.on(eventName, handler),
  emitLocal: (eventName: string, payload: unknown) =>
    pluginEventBusCore.emitLocal(eventName, payload),
  emit: (eventName: string, payload: unknown) =>
    pluginEventBusCore.emit(eventName, payload),
  listenerCount: (eventName: string) =>
    pluginEventBusCore.listenerCount(eventName),
  clear: () => pluginEventBusCore.clear(),
  registry: pluginRegistry,
  reconcile: pluginReconcile,
});

export { createPluginEventBus, installPluginEventBus } from "./lib/pluginEventBus";
export { runPluginCommand } from "./lib/api";
export { parsePluginPayload } from "./lib/parsePayload";
export {
  bindPluginHostClient,
  getPluginHostClient,
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
  resetPluginClientState,
  type PluginHostClientLike,
} from "./lib/pluginClientRef";
export { mountPluginModalDialog } from "./components/PluginModalDialog.native";
export { mountPluginNoticeContainer } from "./components/PluginNoticeContainer.native";
export { mountPluginPromptDialog } from "./components/PluginPromptDialog.native";
export { mountPluginViewHost } from "./components/PluginViewHost.native";
export type {
  PluginCommandRegistration,
  PluginEditorExtensionRegistration,
  PluginEventMessage,
  PluginLeafRegistration,
  PluginModalPayload,
  PluginNoticePayload,
  PluginOpenLeafPayload,
  PluginPromptPayload,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
  PluginViewRegistration,
} from "./types";
