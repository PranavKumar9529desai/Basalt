import type { CoreTransport } from "./transport";

export type FakeTransportKind = "query" | "bulk" | "host";

export interface FakeTransportCall {
  kind: FakeTransportKind;
  endpoint: string;
  args: Record<string, unknown> | undefined;
}

type Listener = (payload: unknown) => void;
type ResultFn = (args: Record<string, unknown> | undefined) => unknown;

/**
 * In-memory `CoreTransport` for tests: records every call as plain state,
 * answers from per-endpoint results, and delivers emitted events to the
 * listeners the hub registered. Not re-exported from the barrel.
 */
export interface FakeTransport extends CoreTransport {
  readonly calls: FakeTransportCall[];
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

  const dispatch =
    (kind: FakeTransportKind) =>
    async (endpoint: string, args?: Record<string, unknown>) => {
      calls.push({ kind, endpoint, args });
      return resolve(endpoint, args) as never;
    };

  const listen = <T,>(
    topic: string,
    handler: (payload: T) => void,
  ): Promise<() => void> => {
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
    query: dispatch("query"),
    bulk: dispatch("bulk"),
    host: dispatch("host"),
    listen,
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
