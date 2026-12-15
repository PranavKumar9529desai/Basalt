import {
  expectSuccess,
  getDirectTransport,
  listen,
  type TransportOutcome,
} from "@workspace/platform";
import type { bulk, hostCommands, queries } from "@workspace/platform";

export type { DirectTransport } from "@workspace/platform";

type QueryTable = typeof queries;
type BulkTable = typeof bulk;
type HostTable = typeof hostCommands;

export type QueryEndpointName = keyof QueryTable;
export type BulkEndpointName = keyof BulkTable;
export type HostEndpointName = keyof HostTable;

/** Args tuple of one generated endpoint function. */
type TableArgsTuple<F> = F extends (...args: infer P) => unknown ? P : never;

/** Success payload of one generated endpoint function. */
type TableResult<F> = F extends (...args: never[]) => Promise<infer R>
  ? R extends { readonly value: infer V }
    ? V
    : never
  : never;

/**
 * The seam the `App` hub talks through for events and the few hub-owned
 * commands (settings persist, ingress revision pull, workspace snapshot,
 * plugin leaf extensions). Endpoint names, argument tuples, and result
 * types come from the generated platform tables — there is no caller
 * result-type override. Production wiring rides the platform direct
 * transport singleton (ADR-0140 decision 9); tests inject an in-memory
 * fake, so the whole hub runs with zero Electron runtime.
 */
export interface CoreTransport {
  query<E extends QueryEndpointName>(
    endpoint: E,
    ...args: TableArgsTuple<QueryTable[E]>
  ): Promise<TableResult<QueryTable[E]>>;
  bulk<E extends BulkEndpointName>(
    endpoint: E,
    ...args: TableArgsTuple<BulkTable[E]>
  ): Promise<TableResult<BulkTable[E]>>;
  host<E extends HostEndpointName>(
    endpoint: E,
    ...args: TableArgsTuple<HostTable[E]>
  ): Promise<TableResult<HostTable[E]>>;
  listen<T = unknown>(
    topic: string,
    handler: (payload: T) => void,
  ): Promise<() => void>;
}

/** Production transport over the platform direct singleton (`getDirectTransport`). */
export function createPlatformTransport(): CoreTransport {
  const transport = getDirectTransport();
  const call = async <T>(outcome: Promise<TransportOutcome<T>>): Promise<T> =>
    expectSuccess(await outcome);
  return {
    query: (endpoint, args) =>
      call(
        transport.send(endpoint, args as Record<string, unknown> | undefined),
      ),
    bulk: (endpoint, args) =>
      call(
        transport.sendBinary(
          endpoint,
          args as Record<string, unknown> | undefined,
        ),
      ),
    host: (endpoint, args) =>
      call(
        transport.send(endpoint, args as Record<string, unknown> | undefined),
      ),
    listen(topic, handler) {
      return listen(topic, handler);
    },
  } as CoreTransport;
}
