import {
  bulk,
  expectSuccess,
  hostCommands,
  listen,
  queries,
  type SendOutcome,
} from "@workspace/platform";

type QueryTable = typeof queries;
type BulkTable = typeof bulk;
type HostTable = typeof hostCommands;

export type QueryEndpointName = keyof QueryTable;
export type BulkEndpointName = keyof BulkTable;
export type HostEndpointName = keyof HostTable;

/** Args tuple element of one generated endpoint function. */
type TableArgs<F> = F extends (...args: infer P) => unknown ? P[0] : never;

/** Success payload of one generated endpoint function. */
type TableResult<F> = F extends (...args: never[]) => Promise<infer R>
  ? R extends { readonly value: infer V }
    ? V
    : never
  : never;

/** Vault tree bulk args, as generated for `get_vault_tree`. */
export type VaultTreeArgs = NonNullable<
  TableArgs<BulkTable["get_vault_tree"]>
>;

/**
 * The seam every `App` client talks through. The first overload of each
 * method takes its endpoint name and argument/result shapes from the
 * generated platform tables, so a mistyped name fails typecheck. The
 * second overload serves the generic client facades, which pass a caller
 * result type through; its endpoint parameter is the same name union.
 * Production wiring wraps `@workspace/platform`; tests inject an
 * in-memory fake, so the whole hub runs with zero Electron runtime.
 */
export interface CoreTransport {
  query<E extends QueryEndpointName>(
    endpoint: E,
    args?: TableArgs<QueryTable[E]>,
  ): Promise<TableResult<QueryTable[E]>>;
  query<T>(endpoint: QueryEndpointName, args?: Record<string, unknown>): Promise<T>;
  bulk<E extends BulkEndpointName>(
    endpoint: E,
    args?: TableArgs<BulkTable[E]>,
  ): Promise<TableResult<BulkTable[E]>>;
  bulk<T>(endpoint: BulkEndpointName, args?: Record<string, unknown>): Promise<T>;
  host<E extends HostEndpointName>(
    endpoint: E,
    args?: TableArgs<HostTable[E]>,
  ): Promise<TableResult<HostTable[E]>>;
  host<T>(endpoint: HostEndpointName, args?: Record<string, unknown>): Promise<T>;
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
  } as CoreTransport;
}
