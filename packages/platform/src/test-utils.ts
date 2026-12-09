/**
 * In-memory fake of the platform bridge for tests
 * ('@workspace/platform/test-utils').
 *
 * Satisfies PlatformBridge and records every observable interaction
 * (subscriptions, delivered events, invocations) as plain state, so suites
 * assert that state instead of mock call counts.
 */
import type { PlatformBridge, UnlistenFn } from "./bridge";

export interface PlatformInvocation {
  readonly cmd: string;
  readonly args?: Record<string, unknown>;
}

export interface DeliveredPlatformEvent {
  readonly event: string;
  readonly payload: unknown;
}

export interface FakePlatformOptions {
  readonly runtime?: PlatformBridge["runtime"];
}

export interface FakePlatform extends PlatformBridge {
  readonly invocations: readonly PlatformInvocation[];
  readonly deliveredEvents: readonly DeliveredPlatformEvent[];
  setInvokeResult(cmd: string, result: unknown): void;
  emit<T>(event: string, payload: T): void;
  invocationCount(cmd?: string): number;
  listenerCount(event?: string): number;
  clearInvocations(): void;
  reset(): void;
  readonly queries: Record<
    string,
    (...args: unknown[]) => Promise<{ ok: true; value: unknown }>
  >;
}

type Listener = (payload: unknown) => void;

export function createFakePlatform(
  options: FakePlatformOptions = {},
): FakePlatform {
  const listeners = new Map<string, Set<Listener>>();
  const results = new Map<string, unknown>();
  const invocations: PlatformInvocation[] = [];
  const deliveredEvents: DeliveredPlatformEvent[] = [];

  const resolveResult = (cmd: string, args?: Record<string, unknown>) => {
    const result = results.get(cmd);
    return typeof result === "function"
      ? (result as (value?: Record<string, unknown>) => unknown)(args)
      : result;
  };

  const invoke = async <T = unknown>(
    cmd: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    invocations.push(args === undefined ? { cmd } : { cmd, args });
    return resolveResult(cmd, args) as T;
  };

  const listen = <T = unknown>(
    event: string,
    handler: (payload: T) => void,
  ): Promise<UnlistenFn> => {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(handler as Listener);
    return Promise.resolve(() => {
      set.delete(handler as Listener);
    });
  };

  const queries = new Proxy(
    {} as Record<
      string,
      (...args: unknown[]) => Promise<{ ok: true; value: unknown }>
    >,
    {
      get(_target, endpoint: string) {
        if (typeof endpoint !== "string") return undefined;
        return async (...args: unknown[]) => {
          const first = args[0];
          const value = await invoke(
            endpoint,
            first !== null && typeof first === "object"
              ? (first as Record<string, unknown>)
              : undefined,
          );
          return { ok: true as const, value };
        };
      },
    },
  );

  return {
    runtime: options.runtime ?? "electron",
    invocations,
    deliveredEvents,
    invoke,
    listen,
    queries,
    setInvokeResult: (cmd, result) => {
      results.set(cmd, result);
    },
    emit: (event, payload) => {
      deliveredEvents.push({ event, payload });
      for (const handler of listeners.get(event) ?? []) {
        handler(payload);
      }
    },
    invocationCount: (cmd) =>
      cmd === undefined
        ? invocations.length
        : invocations.filter((entry) => entry.cmd === cmd).length,
    listenerCount: (event) => {
      if (event !== undefined) return listeners.get(event)?.size ?? 0;
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
    clearInvocations: () => {
      invocations.length = 0;
    },
    reset: () => {
      listeners.clear();
      results.clear();
      invocations.length = 0;
      deliveredEvents.length = 0;
    },
  };
}
