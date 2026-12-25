// Lazy UI entry for the plugins feature.
import { lazy } from "react";
import { pluginEventBus as pluginEventBusCore } from "./lib/pluginEventBus";
import * as pluginRegistry from "./lib/registry";
import * as pluginReconcile from "./lib/reconcile";

export const pluginEventBus = Object.assign(pluginEventBusCore, {
  registry: pluginRegistry,
  reconcile: pluginReconcile,
});

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
export const PluginModalDialog = lazy(() =>
  import("./components/PluginModalDialog").then((m) => ({
    default: m.PluginModalDialog,
  })),
);
export const PluginNoticeContainer = lazy(() =>
  import("./components/PluginNoticeContainer").then((m) => ({
    default: m.PluginNoticeContainer,
  })),
);
export const PluginPromptDialog = lazy(() =>
  import("./components/PluginPromptDialog").then((m) => ({
    default: m.PluginPromptDialog,
  })),
);
export const PluginViewHost = lazy(() =>
  import("./components/PluginViewHost").then((m) => ({
    default: m.PluginViewHost,
  })),
);
export { usePlugins } from "./hooks/usePlugins";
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
