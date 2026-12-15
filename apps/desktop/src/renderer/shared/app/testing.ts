import type { DirectTransport } from "@workspace/platform";

export interface FakeTransportCall {
  endpoint: string;
  args: Record<string, unknown> | undefined;
}

type Listener = (payload: unknown) => void;
type ResultFn = (args: Record<string, unknown> | undefined) => unknown;
type ListenFn = <T>(
  topic: string,
  handler: (payload: T) => void,
) => Promise<() => void>;

/**
 * In-memory `DirectTransport` for tests: records every call as plain
 * state, answers from per-endpoint results as coded outcomes, and
 * delivers emitted events to the listeners the hub registered through
 * `listen`. Not re-exported from the barrel.
 */
export interface FakeTransport extends DirectTransport {
  readonly calls: FakeTransportCall[];
  readonly listen: ListenFn;
  setResult(endpoint: string, result: unknown): void;
  emit(topic: string, payload: unknown): void;
  listenerCount(topic?: string): number;
  callsTo(endpoint: string): FakeTransportCall[];
  clearCalls(): void;
  reset(): void;
}

export function createFakeTransport(): FakeTransport {
  const listeners = new Map<string, Set<Listener>>();
  const results = new Map<string, unknown>();
  const calls: FakeTransportCall[] = [];

  const resolve = (endpoint: string, args?: Record<string, unknown>) => {
    const result = results.get(endpoint);
    return typeof result === "function"
      ? (result as ResultFn)(args)
      : result;
  };

  const send = async (endpoint: string, args?: Record<string, unknown>) => {
    calls.push({ endpoint, args });
    return { ok: true as const, value: (await resolve(endpoint, args)) as never };
  };

  const listen: ListenFn = (topic, handler) => {
    let set = listeners.get(topic);
    if (!set) {
      set = new Set();
      listeners.set(topic, set);
    }
    const listener = handler as Listener;
    set.add(listener);
    return Promise.resolve(() => {
      set.delete(listener);
    });
  };

  return {
    calls,
    listen,
    send,
    sendBinary: send,
    sendBytes: send,
    attachPort: () => undefined,
    shutdown: () => undefined,
    pendingCount: 0,
    droppedFrames: 0,
    setResult(endpoint, result) {
      results.set(endpoint, result);
    },
    emit(topic, payload) {
      for (const listener of listeners.get(topic) ?? []) {
        listener(payload);
      }
    },
    listenerCount(topic) {
      if (topic !== undefined) return listeners.get(topic)?.size ?? 0;
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
    callsTo(endpoint) {
      return calls.filter((call) => call.endpoint === endpoint);
    },
    clearCalls() {
      calls.length = 0;
    },
    reset() {
      listeners.clear();
      results.clear();
      calls.length = 0;
    },
  };
}
