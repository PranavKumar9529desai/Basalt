import {
  BYTE_COMMANDS,
  binaryBodyEndpoints,
  bulkEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
  type DirectPortLike,
  type DirectTransport,
  type SendOptions,
  type TransportErrorCode,
  type TransportOutcome,
} from "@workspace/platform";

export interface FakeTransportCall {
  endpoint: string;
  args: Record<string, unknown> | undefined;
  /** True when the call arrived through `sendBinary` (bulk byte route). */
  binary?: boolean;
  /** True when the call arrived through `sendBytes` (raw byte input). */
  bytes?: boolean;
}

type Listener = (payload: unknown) => void;
type ResultFn = (args: Record<string, unknown> | undefined) => unknown;
type ListenFn = <T>(
  topic: string,
  handler: (payload: T) => void,
) => Promise<() => void>;

/** Commands the real transport would route; anything else is unknown. */
const knownCommands: readonly string[] = Object.freeze([
  ...queryEndpoints,
  ...binaryBodyEndpoints,
  ...bulkEndpoints,
  ...hostCommandEndpoints,
  ...BYTE_COMMANDS,
]);

const bulkNames: readonly string[] = Object.freeze([...bulkEndpoints]);

/**
 * In-memory `DirectTransport` for tests. Records calls, answers from
 * per-endpoint stubs as coded outcomes (`setResult` / `setError` /
 * `setNeverSettle`), enforces the bulk/byte routes, honors abort,
 * `timeoutMs`, and `shutdown()`, and delivers `emit`ed events to
 * `listen`ers. Not re-exported from the barrel.
 */
export interface FakeTransport extends DirectTransport {
  readonly calls: FakeTransportCall[];
  readonly listen: ListenFn;
  /** Port recorded by the last `attachPort` call (queue-until-port tests). */
  readonly attachedPort: DirectPortLike | null;
  setResult(endpoint: string, result: unknown): void;
  /** Stub `endpoint` to settle with this coded failure. */
  setError(endpoint: string, code: TransportErrorCode, message: string): void;
  /** Stub `endpoint` so sends hang until timeoutMs/abort/shutdown. */
  setNeverSettle(endpoint: string): void;
  emit(topic: string, payload: unknown): void;
  /** Simulate a transport reset notification (core respawn / overflow). */
  triggerReset(reason?: string): void;
  listenerCount(topic?: string): number;
  callsTo(endpoint: string): FakeTransportCall[];
  clearCalls(): void;
  reset(): void;
}

interface PendingEntry {
  readonly endpoint: string;
  finish(outcome: TransportOutcome<never>): void;
}

export function createFakeTransport(): FakeTransport {
  const listeners = new Map<string, Set<Listener>>();
  const resetListeners = new Set<(reason: string) => void>();
  const results = new Map<string, unknown>();
  const errors = new Map<
    string,
    { code: TransportErrorCode; message: string }
  >();
  const neverSettle = new Set<string>();
  const pending = new Set<PendingEntry>();
  const calls: FakeTransportCall[] = [];
  let inFlight = 0;
  let dropped = 0;
  let shutDown = false;
  let attachedPort: DirectPortLike | null = null;
  let generation = 0;

  const resolve = (endpoint: string, args?: Record<string, unknown>) => {
    const result = results.get(endpoint);
    return typeof result === "function"
      ? (result as ResultFn)(args)
      : result;
  };

  const failure = (
    endpoint: string,
    code: TransportErrorCode,
    message: string,
  ): TransportOutcome<never> => ({
    ok: false,
    error: { code, endpoint, message },
  });

  const dispatch = (
    endpoint: string,
    args: Record<string, unknown> | undefined,
    options: SendOptions | undefined,
    kind: "send" | "binary" | "bytes",
  ): Promise<TransportOutcome<never>> => {
    calls.push({ endpoint, args, binary: kind === "binary", bytes: kind === "bytes" });
    if (shutDown) {
      return Promise.resolve(
        failure(endpoint, "shutdown", "transport shut down"),
      );
    }
    if (options?.signal?.aborted) {
      return Promise.resolve(
        failure(endpoint, "aborted", "request aborted"),
      );
    }
    if (kind === "binary" && !bulkNames.includes(endpoint)) {
      return Promise.resolve(
        failure(
          endpoint,
          "unknown_command",
          `unknown command: ${endpoint} (sendBinary requires a bulk endpoint)`,
        ),
      );
    }
    if (kind === "bytes" && !BYTE_COMMANDS.includes(endpoint)) {
      return Promise.resolve(
        failure(endpoint, "unknown_command", `unknown command: ${endpoint}`),
      );
    }
    if (!knownCommands.includes(endpoint)) {
      return Promise.resolve(
        failure(endpoint, "unknown_command", `unknown command: ${endpoint}`),
      );
    }
    const coded = errors.get(endpoint);
    if (coded) {
      return Promise.resolve(failure(endpoint, coded.code, coded.message));
    }

    inFlight++;
    return new Promise<TransportOutcome<never>>((resolvePromise) => {
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const signal = options?.signal;
      const finish = (outcome: TransportOutcome<never>): void => {
        if (finished) return;
        finished = true;
        pending.delete(entry);
        inFlight--;
        if (timer !== null) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolvePromise(outcome);
      };
      const entry: PendingEntry = { endpoint, finish };
      const onAbort = (): void =>
        finish(failure(endpoint, "aborted", "request aborted"));
      pending.add(entry);

      const timeoutMs = options?.timeoutMs;
      if (timeoutMs !== undefined && timeoutMs > 0) {
        timer = setTimeout(
          () =>
            finish(
              failure(endpoint, "timeout", `timed out after ${timeoutMs}ms`),
            ),
          timeoutMs,
        );
      }
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      if (neverSettle.has(endpoint)) {
        // Invoke the stub synchronously so gated resolvers assigned inside
        // the result function exist; its value is simply not raced here.
        try {
          void resolve(endpoint, args);
        } catch {
          // This stub path drops the stub's own failure by design.
        }
        return;
      }
      // Invoke the stub synchronously (as the old fake did): gated-result
      // tests assign their resolver inside the result function and call it
      // right after send() returns.
      let resultPromise: Promise<unknown>;
      try {
        resultPromise = Promise.resolve(resolve(endpoint, args));
      } catch (cause) {
        resultPromise = Promise.reject(cause);
      }
      resultPromise.then(
        (value) => {
          if (value instanceof Error) {
            finish(failure(endpoint, "internal", value.message));
            return;
          }
          if (signal?.aborted) {
            finish(failure(endpoint, "aborted", "request aborted"));
            return;
          }
          if (kind === "binary") {
            const bytes =
              value instanceof Uint8Array
                ? value
                : value instanceof ArrayBuffer
                  ? new Uint8Array(value)
                  : null;
            if (bytes === null) {
              finish(
                failure(
                  endpoint,
                  "invalid_frame",
                  `bulk endpoint '${endpoint}' did not return bytes`,
                ),
              );
              return;
            }
            finish({ ok: true, value: bytes as never });
            return;
          }
          finish({ ok: true, value: value as never });
        },
        (cause) =>
          finish(
            failure(
              endpoint,
              "internal",
              cause instanceof Error ? cause.message : String(cause),
            ),
          ),
      );
    });
  };

  const track = (topic: string, handler: Listener): (() => void) => {
    let set = listeners.get(topic);
    if (!set) {
      set = new Set();
      listeners.set(topic, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  };

  const listen: ListenFn = (topic, handler) =>
    Promise.resolve(track(topic, handler as Listener));

  const notifyReset = (reason: string): void => {
    for (const listener of Array.from(resetListeners)) listener(reason);
  };

  const fake: FakeTransport = {
    calls,
    listen,
    get attachedPort() {
      return attachedPort;
    },
    send: ((endpoint: string, args?: Record<string, unknown>, options?: SendOptions) =>
      dispatch(endpoint, args, options, "send")) as FakeTransport["send"],
    sendBinary: ((endpoint: string, args?: Record<string, unknown>, options?: SendOptions) =>
      dispatch(endpoint, args, options, "binary")) as FakeTransport["sendBinary"],
    sendBytes: ((
      endpoint: string,
      args: Record<string, unknown>,
      _bytes: Uint8Array,
      options?: SendOptions,
    ) => dispatch(endpoint, args, options, "bytes")) as FakeTransport["sendBytes"],
    attachPort: (port) => {
      if (attachedPort && attachedPort !== port) {
        for (const entry of Array.from(pending)) {
          entry.finish(failure(entry.endpoint, "core_restarted", "core restarted"));
        }
        generation = 0;
        notifyReset("core-respawn");
      }
      attachedPort = port;
    },
    shutdown: () => {
      shutDown = true;
      for (const entry of Array.from(pending)) {
        entry.finish(
          failure(entry.endpoint, "shutdown", "transport shut down"),
        );
      }
    },
    advanceGeneration: () => {
      generation += 1;
      return generation;
    },
    adoptGeneration: (next) => {
      if (Number.isFinite(next) && next > generation) generation = next;
    },
    snapshotGeneration: () => generation,
    onEvent: (topic, handler) => track(topic, handler as Listener),
    onReset: (handler) => {
      resetListeners.add(handler);
      return () => {
        resetListeners.delete(handler);
      };
    },
    setIpcTimingListener: () => {},
    get pendingCount() {
      return inFlight;
    },
    get droppedFrames() {
      return dropped;
    },
    setResult(endpoint, result) {
      results.set(endpoint, result);
      errors.delete(endpoint);
    },
    setError(endpoint, code, message) {
      errors.set(endpoint, { code, message });
    },
    setNeverSettle(endpoint) {
      neverSettle.add(endpoint);
    },
    emit(topic, payload) {
      if (topic === "vault:reset") {
        const reason =
          typeof payload === "object" &&
          payload !== null &&
          typeof (payload as { reason?: unknown }).reason === "string"
            ? (payload as { reason: string }).reason
            : "event-overflow";
        notifyReset(reason);
      }
      const set = listeners.get(topic);
      if (!set || set.size === 0) {
        if (topic !== "vault:reset" || resetListeners.size === 0) dropped++;
        return;
      }
      for (const listener of set) {
        listener(payload);
      }
    },
    triggerReset(reason = "core-respawn") {
      notifyReset(reason);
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
      resetListeners.clear();
      results.clear();
      errors.clear();
      neverSettle.clear();
      calls.length = 0;
      dropped = 0;
      shutDown = false;
      attachedPort = null;
      generation = 0;
      for (const entry of Array.from(pending)) {
        entry.finish(
          failure(entry.endpoint, "shutdown", "transport shut down"),
        );
      }
    },
  };
  return fake;
}
