import { DisposableStore } from "@workspace/utils";
import {
  bridgeHostAdapter,
  bulk,
  createDirectTransport,
  expectSuccess,
  hostCommands,
  listen,
  queries,
  type DirectPortLike,
  type DirectTransport,
  type SendOutcome,
} from "@workspace/platform";

export type { DirectTransport } from "@workspace/platform";

type QueryTable = typeof queries;
type BulkTable = typeof bulk;
type HostTable = typeof hostCommands;

export type QueryEndpointName = keyof QueryTable;
export type BulkEndpointName = keyof BulkTable;
export type HostEndpointName = keyof HostTable;

/** Args tuple of one generated endpoint function. */
type TableArgsTuple<F> = F extends (...args: infer P) => unknown ? P : never;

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
 * The seam every `App` client talks through. Endpoint names and argument
 * tuples come from the generated platform tables, so mistyped names or
 * invalid payload shapes fail typecheck. Production wiring wraps
 * `@workspace/platform`; tests inject an in-memory fake, so the whole hub
 * runs with zero Electron runtime.
 */
export interface CoreTransport {
  query<E extends QueryEndpointName, T = TableResult<QueryTable[E]>>(
    endpoint: E,
    ...args: TableArgsTuple<QueryTable[E]>
  ): Promise<T>;
  bulk<E extends BulkEndpointName, T = TableResult<BulkTable[E]>>(
    endpoint: E,
    ...args: TableArgsTuple<BulkTable[E]>
  ): Promise<T>;
  host<E extends HostEndpointName, T = TableResult<HostTable[E]>>(
    endpoint: E,
    ...args: TableArgsTuple<HostTable[E]>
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
  } as CoreTransport;
}

class HubPortAdapter implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  private listening = false;
  private readonly onPortMessage = (event: MessageEvent): void => {
    this.onmessage?.({ data: event.data });
  };
  private readonly onPortClose = (): void => {
    this.onclose?.(undefined);
  };

  constructor(private readonly port: MessagePort) {}

  postMessage(data: Uint8Array): void {
    this.port.postMessage(data);
  }

  start(): void {
    if (this.listening) return;
    this.listening = true;
    this.port.addEventListener("message", this.onPortMessage);
    this.port.addEventListener("close", this.onPortClose);
    this.port.start();
  }
}

let hubTransport: DirectTransport | null = null;
let hubTransportListening = false;
const hubDisposables = new DisposableStore();

// Process-wide direct-port transport for the hub clients (ADR-0140/9),
// created lazily; tests inject their own transport instead.
export function getHubDirectTransport(): DirectTransport {
  if (hubTransport) return hubTransport;
  hubTransport = createDirectTransport({
    host: bridgeHostAdapter((cmd, args) => {
      const bridge = typeof window !== "undefined" ? window.basalt : undefined;
      if (!bridge) {
        return Promise.reject(
          new Error(`[hub transport] host bridge unavailable for '${cmd}'`),
        );
      }
      return bridge.invoke(cmd, args);
    }),
  });
  if (typeof window !== "undefined" && !hubTransportListening) {
    hubTransportListening = true;
    const transport = hubTransport;
    hubDisposables.addEventListener(window, "message", (event: MessageEvent) => {
      if (event.source !== window || event.data !== "basalt:core-port") return;
      const port = event.ports?.[0];
      if (port) transport.attachPort(new HubPortAdapter(port));
    });
    window.postMessage("basalt:core-ready", "*");
  }
  return hubTransport;
}
