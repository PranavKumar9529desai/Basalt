import { dispatchPluginEvent } from "./api";
import { getPluginHostClient } from "./pluginClientRef";

type EventHandler = (payload: unknown) => void;

/**
 * PluginEventBus — In-memory typed pub/sub broker for webview components (ADR-049).
 *
 * Facilitates two-way communication:
 * 1. Webview components subscribe with `on(eventName, handler)` to receive events from plugins or other components.
 * 2. `emitLocal(eventName, payload)` dispatches to local listeners only (used when a `plugin://event` arrives from the core plugin host).
 * 3. `emit(eventName, payload)` dispatches locally AND forwards to the Rust plugin host via `dispatchPluginEvent`.
 */
class PluginEventBus {
  private handlers = new Map<string, Set<EventHandler>>();

  on(eventName: string, handler: EventHandler): () => void {
    let set = this.handlers.get(eventName);
    if (!set) {
      set = new Set();
      this.handlers.set(eventName, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.handlers.delete(eventName);
      }
    };
  }

  emitLocal(eventName: string, payload: unknown): void {
    const set = this.handlers.get(eventName);
    if (set) {
      for (const handler of set) {
        try {
          handler(payload);
        } catch (err) {
          console.error(
            `[PluginEventBus] handler error for ${eventName}:`,
            err,
          );
        }
      }
    }
  }

  emit(eventName: string, payload: unknown): void {
    this.emitLocal(eventName, payload);
    const hasActivePlugins =
      getPluginHostClient()?.plugins.some((p) => p.status.kind === "loaded") ??
      false;
    if (!hasActivePlugins) {
      return;
    }
    const serialized =
      typeof payload === "string" ? payload : JSON.stringify(payload);
    void dispatchPluginEvent(eventName, serialized).catch((err) => {
      console.error(
        `[PluginEventBus] dispatchPluginEvent failed for ${eventName}:`,
        err,
      );
    });
  }
}

export const pluginEventBus = new PluginEventBus();
