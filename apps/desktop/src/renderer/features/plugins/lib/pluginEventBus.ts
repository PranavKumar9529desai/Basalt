import { dispatchPluginEvent } from "./api";
import { getPluginHostClient } from "./pluginClientRef";
import { PluginEventBusCore } from "./pluginEventBusCore";

/**
 * PluginEventBus — In-memory typed pub/sub broker for webview components
 * (ADR-049). The reusable broker lives in `pluginEventBusCore.ts`; the active
 * vault runtime creates one broker and installs it for the lazy UI facade.
 */
let activeBus: PluginEventBusCore | null = null;

export function createPluginEventBus(): PluginEventBusCore {
  return new PluginEventBusCore({
    hasActivePlugins: () =>
      getPluginHostClient()?.plugins.some((p) => p.status.kind === "loaded") ??
      false,
    // Defer the module lookup to emit time so partial test mocks of `./api`
    // keep working when the bus is constructed.
    dispatch: (eventName, serializedPayload) =>
      dispatchPluginEvent(eventName, serializedPayload),
  });
}

export function installPluginEventBus(bus: PluginEventBusCore | null): void {
  activeBus = bus;
}

export const pluginEventBus = Object.freeze({
  on(eventName: string, handler: (payload: unknown) => void): () => void {
    return activeBus?.on(eventName, handler) ?? (() => {});
  },
  emitLocal(eventName: string, payload: unknown): void {
    activeBus?.emitLocal(eventName, payload);
  },
  emit(eventName: string, payload: unknown): void {
    activeBus?.emit(eventName, payload);
  },
  listenerCount(eventName: string): number {
    return activeBus?.listenerCount(eventName) ?? 0;
  },
  clear(): void {
    activeBus?.clear();
  },
});
