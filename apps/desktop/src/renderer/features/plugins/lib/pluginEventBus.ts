import { dispatchPluginEvent } from "./api";
import { getPluginHostClient } from "./pluginClientRef";
import { PluginEventBusCore } from "./pluginEventBusCore";

/**
 * PluginEventBus — In-memory typed pub/sub broker for webview components
 * (ADR-049). The reusable broker lives in `pluginEventBusCore.ts`; this
 * module binds it to the renderer's active plugin client and host dispatch.
 */
export const pluginEventBus = new PluginEventBusCore({
  hasActivePlugins: () =>
    getPluginHostClient()?.plugins.some((p) => p.status.kind === "loaded") ??
    false,
  // Defer the module lookup to emit time so partial test mocks of `./api`
  // keep working when the bus is constructed.
  dispatch: (eventName, serializedPayload) =>
    dispatchPluginEvent(eventName, serializedPayload),
});
