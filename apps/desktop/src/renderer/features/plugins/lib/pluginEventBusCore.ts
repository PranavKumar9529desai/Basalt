export type PluginEventHandler = (payload: unknown) => void;

export type PluginEventDispatch = (
  eventName: string,
  serializedPayload: string,
) => Promise<void>;

export interface PluginEventBusOptions {
  hasActivePlugins?: () => boolean;
  dispatch?: PluginEventDispatch;
}

/**
 * Pure per-instance plugin event bus. Host persistence/active-plugin checks
 * are injected so feature runtimes can use an isolated broker without
 * importing endpoint or UI modules.
 */
export class PluginEventBusCore {
  private readonly handlers = new Map<string, Set<PluginEventHandler>>();
  private readonly hasActivePlugins: () => boolean;
  private readonly dispatch: PluginEventDispatch | undefined;

  constructor(options: PluginEventBusOptions = {}) {
    this.hasActivePlugins = options.hasActivePlugins ?? (() => false);
    this.dispatch = options.dispatch;
  }

  on(eventName: string, handler: PluginEventHandler): () => void {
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
    if (!this.dispatch || !this.hasActivePlugins()) {
      return;
    }
    const serialized =
      typeof payload === "string" ? payload : JSON.stringify(payload);
    try {
      void this.dispatch(eventName, serialized).catch((err) => {
        console.error(
          `[PluginEventBus] dispatchPluginEvent failed for ${eventName}:`,
          err,
        );
      });
    } catch (err) {
      console.error(
        `[PluginEventBus] dispatchPluginEvent failed for ${eventName}:`,
        err,
      );
    }
  }

  listenerCount(eventName: string): number {
    return this.handlers.get(eventName)?.size ?? 0;
  }

  clear(): void {
    this.handlers.clear();
  }
}
