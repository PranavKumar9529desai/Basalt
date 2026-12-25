// Lazy UI entry for the plugins feature.
import { pluginEventBus as pluginEventBusCore } from "./lib/pluginEventBus";
import * as pluginRegistry from "./lib/registry";
import * as pluginReconcile from "./lib/reconcile";

export const pluginEventBus = Object.assign(pluginEventBusCore, {
  registry: pluginRegistry,
  reconcile: pluginReconcile,
});

export { runPluginCommand } from "./lib/api";
export { parsePluginPayload } from "./lib/parsePayload";
export {
  bindPluginHostClient,
  getPluginHostClient,
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
  type PluginHostClientLike,
} from "./lib/pluginClientRef";
export { usePluginsStore } from "./store";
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
