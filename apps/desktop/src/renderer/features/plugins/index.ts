// Lazy UI entry for the plugins feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
export { PluginModalDialog } from "./components/PluginModalDialog";
export { PluginNoticeContainer } from "./components/PluginNoticeContainer";
export { PluginPromptDialog } from "./components/PluginPromptDialog";
export { PluginViewHost } from "./components/PluginViewHost";
export { usePlugins } from "./hooks/usePlugins";
export { runPluginCommand } from "./lib/api";
export { pluginEventBus } from "./lib/pluginEventBus";
export { parsePluginPayload } from "./lib/parsePayload";
export {
  bindPluginHostClient,
  getPluginHostClient,
  getPluginRegistrySnapshot,
  subscribePluginHostClient,
  type PluginHostClientLike,
} from "./lib/pluginClientRef";
export { usePluginsStore } from "./store";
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
