import {
  BYTE_COMMANDS,
  bulkEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
  type DirectTransport,
  type SendOptions,
  type TransportOutcome,
} from "@workspace/platform";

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

/** Commands the real transport would route; anything else is unknown. */
const knownCommands: ReadonlySet<string> = new Set<string>([
  ...queryEndpoints,
  ...bulkEndpoints,
  ...hostCommandEndpoints,
  ...BYTE_COMMANDS,
]);

const ABORTED = Symbol("fake-transport-aborted");

/**
 * In-memory `DirectTransport` for tests: records every call as plain
 * state, answers from per-endpoint results as coded outcomes, and
 * delivers emitted events to the listeners the hub registered through
 * `listen`. Fidelity notes (mirroring the real transport, no overbuild):
 * unknown commands settle `unknown_command` instead of succeeding with
 * `undefined`; an `AbortSignal` settles `aborted` (pre-aborted or
 * mid-flight); a throwing result function settles `internal`. A known
 * command with no stubbed result resolves `undefined` — stubs are the
 * test's job. `pendingCount` tracks in-flight sends; `droppedFrames`
 * stays 0 because the fake has no port frames to drop. Not re-exported
 * from the barrel.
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
  let inFlight = 0;

  const resolve = (endpoint: string, args?: Record<string, unknown>) => {
    const result = results.get(endpoint);
    return typeof result === "function"
      ? (result as ResultFn)(args)
      : result;
  };

  const dispatch = async (
    endpoint: string,
    args?: Record<string, unknown>,
    options?: SendOptions,
  ): Promise<TransportOutcome<never>> => {
    calls.push({ endpoint, args });
    if (options?.signal?.aborted) {
      return {
        ok: false,
        error: { code: "aborted", endpoint, message: "request aborted" },
      };
    }
    if (!knownCommands.has(endpoint)) {
      return {
        ok: false,
        error: {
          code: "unknown_command",
          endpoint,
          message: `unknown command: ${endpoint}`,
        },
      };
    }
    inFlight++;
    try {
      // Invoke the stub synchronously (as the old fake did): gated-result
      // tests assign their resolver inside the result function and call it
      // right after send() returns.
      let resultPromise: Promise<unknown>;
      try {
        resultPromise = Promise.resolve(resolve(endpoint, args));
      } catch (cause) {
        resultPromise = Promise.reject(cause);
      }
      const signal = options?.signal;
      let onAbort: (() => void) | null = null;
      const value = signal
        ? await Promise.race([
            resultPromise,
            new Promise<typeof ABORTED>((resolveAbort) => {
              onAbort = () => resolveAbort(ABORTED);
              signal.addEventListener("abort", onAbort, { once: true });
            }),
          ])
        : await resultPromise;
      if (signal && onAbort) signal.removeEventListener("abort", onAbort);
      if (value === ABORTED || signal?.aborted) {
        return {
          ok: false,
          error: { code: "aborted", endpoint, message: "request aborted" },
        };
      }
      return { ok: true, value: value as never };
    } catch (cause) {
      return {
        ok: false,
        error: {
          code: "internal",
          endpoint,
          message: cause instanceof Error ? cause.message : String(cause),
        },
      };
    } finally {
      inFlight--;
    }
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
    send: ((endpoint: string, args?: Record<string, unknown>, options?: SendOptions) =>
      dispatch(endpoint, args, options)) as FakeTransport["send"],
    sendBinary: ((endpoint: string, args?: Record<string, unknown>, options?: SendOptions) =>
      dispatch(endpoint, args, options)) as FakeTransport["sendBinary"],
    sendBytes: ((
      endpoint: string,
      args: Record<string, unknown>,
      _bytes: Uint8Array,
      options?: SendOptions,
    ) => dispatch(endpoint, args, options)) as FakeTransport["sendBytes"],
    attachPort: () => undefined,
    shutdown: () => undefined,
    get pendingCount() {
      return inFlight;
    },
    get droppedFrames() {
      return 0;
    },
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
