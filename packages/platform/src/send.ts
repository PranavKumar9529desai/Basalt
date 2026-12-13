import { getSendTransport } from "./bridge";
import { CoreRestartedError, StaleGenerationError } from "./corePort";
import {
  adoptGenerationFromPayload,
  snapshotGeneration,
} from "./generation";

export {
  advanceGeneration,
  adoptGeneration,
  snapshotGeneration,
} from "./generation";
import type {
  BulkEndpoint,
  BulkEndpoints,
  CoreEndpoints,
  QueryEndpoint,
} from "./generated/core-contract";
import {
  bulkEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
} from "./generated/endpoint-table";
import type { HostEndpoint, HostEndpoints } from "./hostEndpoints";

declare const endpointBrand: unique symbol;

export type EndpointNamespace = "host" | "query" | "bulk";

export interface EndpointId<K extends string, N extends EndpointNamespace> {
  readonly endpoint: K;
  readonly namespace: N;
  readonly [endpointBrand]: true;
}

export type HostCommandId<K extends HostEndpoint = HostEndpoint> = EndpointId<
  K,
  "host"
>;
export type QueryId<K extends QueryEndpoint = QueryEndpoint> = EndpointId<
  K,
  "query"
>;
export type BulkId<K extends BulkEndpoint = BulkEndpoint> = EndpointId<
  K,
  "bulk"
> & { readonly generation: number };

export type RequestArgs<A> =
  Record<string, never> extends A ? [args?: A] : [args: A];

export type SendFailureCode =
  | "bulk_on_host_router"
  | "unknown_endpoint"
  | "transport_unavailable"
  | "request_failed"
  | "stale_generation"
  | "core_restarted";

export interface SendFailureBase {
  readonly code: SendFailureCode;
  readonly endpoint: string;
  readonly message: string;
}

export interface StaleGeneration extends SendFailureBase {
  readonly code: "stale_generation";
  readonly expected: number;
  readonly received: number;
}

export interface CoreRestarted extends SendFailureBase {
  readonly code: "core_restarted";
}

export type TransportFailureCode = Exclude<
  SendFailureCode,
  "stale_generation" | "core_restarted"
>;

export interface TransportFailure extends SendFailureBase {
  readonly code: TransportFailureCode;
}

export type SendFailure = StaleGeneration | CoreRestarted | TransportFailure;

export type SendOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: SendFailure };

export class SendError extends Error {
  readonly failure: SendFailure;

  constructor(failure: SendFailure) {
    super(`${failure.code} (${failure.endpoint}): ${failure.message}`);
    this.name = "SendError";
    this.failure = failure;
  }
}

export function expectSuccess<T>(outcome: SendOutcome<T>): T {
  if (outcome.ok) return outcome.value;
  throw new SendError(outcome.error);
}

export function hostCommandId<K extends HostEndpoint>(
  endpoint: K,
): HostCommandId<K> {
  return { endpoint, namespace: "host" } as HostCommandId<K>;
}

export function queryId<K extends QueryEndpoint>(endpoint: K): QueryId<K> {
  return { endpoint, namespace: "query" } as QueryId<K>;
}

export function bulkId<K extends BulkEndpoint>(
  endpoint: K,
  generation: number = snapshotGeneration(),
): BulkId<K> {
  return { endpoint, namespace: "bulk", generation } as BulkId<K>;
}

export function send<K extends HostEndpoint>(
  id: HostCommandId<K>,
  ...args: RequestArgs<HostEndpoints[K]["args"]>
): Promise<SendOutcome<HostEndpoints[K]["result"]>>;
export function send<K extends QueryEndpoint>(
  id: QueryId<K>,
  ...args: RequestArgs<CoreEndpoints[K]["args"]>
): Promise<SendOutcome<CoreEndpoints[K]["result"]>>;
export function send<K extends BulkEndpoint>(
  id: BulkId<K>,
  ...args: RequestArgs<BulkEndpoints[K]["args"]>
): Promise<SendOutcome<BulkEndpoints[K]["result"]>>;
export async function send(
  id: EndpointId<string, EndpointNamespace> & { generation?: number },
  args?: unknown,
): Promise<SendOutcome<unknown>> {
  const { endpoint, namespace } = id;
  if (namespace === "bulk") {
    if (!bulkNames.has(endpoint))
      return failure(
        "unknown_endpoint",
        endpoint,
        `not a bulk endpoint: ${endpoint}`,
      );
    return request(endpoint, () =>
      getSendTransport().bulkRequest(
        endpoint as BulkEndpoint,
        id.generation ?? snapshotGeneration(),
        args as Record<string, unknown> | undefined,
      ),
    );
  }
  if (bulkNames.has(endpoint))
    return failure(
      "bulk_on_host_router",
      endpoint,
      `${endpoint} can only be sent over the core port`,
    );
  if (namespace === "host" && !hostNames.has(endpoint))
    return failure(
      "unknown_endpoint",
      endpoint,
      `not a host command: ${endpoint}`,
    );
  if (namespace === "query" && !queryNames.has(endpoint))
    return failure("unknown_endpoint", endpoint, `not a query: ${endpoint}`);
  return request(endpoint, async () => {
    const result = await getSendTransport().hostRequest(
      endpoint,
      args as Record<string, unknown> | undefined,
    );
    // A response such as `get_vault_revision` is the core reporting which
    // generation it is on; adopting it keeps the next dispatch stamped to match.
    adoptGenerationFromPayload(result);
    return result;
  });
}

const hostNames: ReadonlySet<string> = new Set<string>(hostCommandEndpoints);
const queryNames: ReadonlySet<string> = new Set<string>(queryEndpoints);
const bulkNames: ReadonlySet<string> = new Set<string>(bulkEndpoints);

function failure(
  code: TransportFailureCode,
  endpoint: string,
  message: string,
): SendOutcome<never> {
  return { ok: false, error: { code, endpoint, message } };
}

async function request(
  endpoint: string,
  dispatch: () => Promise<unknown>,
): Promise<SendOutcome<unknown>> {
  try {
    const value = await dispatch();
    return { ok: true, value };
  } catch (cause) {
    if (cause instanceof StaleGenerationError) {
      return {
        ok: false,
        error: {
          code: "stale_generation",
          endpoint,
          message: cause.message,
          expected: cause.expected,
          received: cause.received,
        },
      };
    }
    if (cause instanceof CoreRestartedError) {
      return {
        ok: false,
        error: {
          code: "core_restarted",
          endpoint,
          message: cause.message,
        },
      };
    }
    const code = getSendTransport().runtime === "web"
      ? "transport_unavailable"
      : "request_failed";
    return failure(
      code,
      endpoint,
      cause instanceof Error ? cause.message : String(cause),
    );
  }
}
