import type { AppEventHandler, AppEventMap, AppEventTopic } from "./types";

type AnyHandler = (payload: never) => void;

/**
 * Typed in-process bus behind `app.events`. Listeners run synchronously in
 * registration order; a throwing listener is isolated from the rest.
 */
export class EventBus {
  private listeners = new Map<AppEventTopic, Set<AnyHandler>>();

  on<T extends AppEventTopic>(
    topic: T,
    listener: AppEventHandler<T>,
  ): () => void {
    let set = this.listeners.get(topic);
    if (!set) {
      set = new Set();
      this.listeners.set(topic, set);
    }
    const handler = listener as AnyHandler;
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  once<T extends AppEventTopic>(
    topic: T,
    listener: AppEventHandler<T>,
  ): () => void {
    const off = this.on(topic, (payload) => {
      off();
      listener(payload);
    });
    return off;
  }

  emit<T extends AppEventTopic>(
    topic: T,
    ...args: AppEventMap[T] extends void ? [] : [payload: AppEventMap[T]]
  ): void {
    const set = this.listeners.get(topic);
    if (!set || set.size === 0) return;
    const payload = args[0] as AppEventMap[T];
    for (const handler of Array.from(set)) {
      try {
        handler(payload as never);
      } catch (err) {
        console.error(`[EventBus] handler error on ${topic}:`, err);
      }
    }
  }

  clear(topic?: AppEventTopic): void {
    if (topic === undefined) {
      this.listeners.clear();
      return;
    }
    this.listeners.delete(topic);
  }

  listenerCount(topic?: AppEventTopic): number {
    if (topic !== undefined) return this.listeners.get(topic)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }
}
