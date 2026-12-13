import {
  bulk,
  expectSuccess,
  hostCommands,
  listen,
  queries,
  type SendOutcome,
} from "@workspace/platform";

/**
 * The seam every `App` client talks through. Production wiring wraps
 * `@workspace/platform`; tests inject an in-memory fake, so the whole hub
 * runs with zero Electron runtime.
 */
export interface CoreTransport {
  query<T = unknown>(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<T>;
  bulk<T = unknown>(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<T>;
  host<T = unknown>(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<T>;
  listen<T = unknown>(
    topic: string,
    handler: (payload: T) => void,
  ): Promise<() => void>;
}

type EndpointFn = (
  args?: Record<string, unknown>,
) => Promise<SendOutcome<unknown>>;

function endpointFn(
  table: object,
  endpoint: string,
  kind: string,
): EndpointFn {
  const fn = (table as Record<string, unknown>)[endpoint];
  if (typeof fn !== "function") {
    throw new Error(`[CoreTransport] unknown ${kind} endpoint: ${endpoint}`);
  }
  return fn as EndpointFn;
}

/** Production transport over the platform bridge (`window.basalt`). */
export function createPlatformTransport(): CoreTransport {
  return {
    async query<T>(endpoint: string, args?: Record<string, unknown>) {
      return expectSuccess(
        await endpointFn(queries, endpoint, "query")(args),
      ) as T;
    },
    async bulk<T>(endpoint: string, args?: Record<string, unknown>) {
      return expectSuccess(
        await endpointFn(bulk, endpoint, "bulk")(args),
      ) as T;
    },
    async host<T>(endpoint: string, args?: Record<string, unknown>) {
      return expectSuccess(
        await endpointFn(hostCommands, endpoint, "host")(args),
      ) as T;
    },
    listen(topic, handler) {
      return listen(topic, handler);
    },
  };
}
