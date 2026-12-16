/**
 * Direct transport (ADR-0140 decisions 9–11): one `send` interface over
 * two adapters.
 *
 * - Rust commands (every query + bulk endpoint) travel the direct
 *   renderer ↔ core port as v4 binary frames (`./wire/directFrame`).
 * - Host/plugin commands stay with the in-process host adapter (the
 *   preload bridge into main), which runs them in the main process.
 *
 * Every call carries a deadline (default 30s, overridable) and an optional
 * `AbortSignal`; outcomes are coded results instead of thrown strings. Core
 * failures arrive as Rust `ErrorCode`s (generated from the contract);
 * transport-local failures (timeout, abort, shutdown, stale generation,
 * unknown command, unavailable port) use the local codes below. Pending
 * requests settle on `shutdown()` or when the port closes. The process-wide
 * singleton (`./singleton`) additionally queues port-bound sends until the
 * first core port attaches, so boot-time callers are not exposed to the transfer race.
 */
import { advanceGeneration, snapshotGeneration } from "./generation";
import { emitIpcTiming, hasIpcTimingListener } from "./ipcTiming";
import type { ErrorCode } from "./generated/types/ErrorCode";
import {
  bulkEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
} from "./generated/endpoint-table";
import {
  decodeDirectFrame,
  DirectFrameError,
  encodeDirectRequest,
  salvageFrameHeader,
  DirectFrameKind,
} from "./wire/directFrame";

export type { ErrorCode };

/** Transport-local codes, layered over the Rust contract codes. */
export type TransportLocalCode =
  | "timeout"
  | "aborted"
  | "shutdown"
  | "transport_unavailable"
  | "invalid_frame"
  | "stale_generation"
  | "unknown_command"
  | "core_restarted";

export type TransportErrorCode = ErrorCode | TransportLocalCode;

export interface CodedTransportError {
  readonly code: TransportErrorCode;
  readonly endpoint: string;
  readonly message: string;
}

export type TransportOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: CodedTransportError };

/**
 * Args tuple for one generated endpoint: optional only when the endpoint's
 * args type admits absence (empty args). Binds the generated tables' shape.
 */
export type RequestArgs<A> =
  Record<string, never> extends A ? [args?: A] : [args: A];

/** A failed transport call as a throwable: carries the coded failure. */
export class TransportCallError extends Error {
  readonly code: TransportErrorCode;
  readonly endpoint: string;
  readonly failure: CodedTransportError;

  constructor(error: CodedTransportError) {
    super(`${error.code} (${error.endpoint}): ${error.message}`);
    this.name = "TransportCallError";
    this.code = error.code;
    this.endpoint = error.endpoint;
    this.failure = error;
  }
}

/** Unwrap a transport outcome, throwing its coded failure on error. */
export function expectSuccess<T>(outcome: TransportOutcome<T>): T {
  if (outcome.ok) return outcome.value;
  throw new TransportCallError(outcome.error);
}

export interface SendOptions {
  /** Per-request deadline in ms; `0` disables it. Default 30_000. */
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export const DEFAULT_TIMEOUT_MS = 30_000;

/** Minimal structural port; a real `MessagePort` satisfies it. */
export interface DirectPortLike {
  postMessage(data: Uint8Array): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose?: ((event: unknown) => void) | null;
  start?(): void;
}

/** In-process host adapter: runs host commands via the preload bridge. */
export interface HostAdapterLike {
  request(endpoint: string, args?: Record<string, unknown>): Promise<unknown>;
}

/** Build a host adapter on top of the preload `window.basalt.invoke`. */
export function bridgeHostAdapter(
  invoke: <T = unknown>(
    cmd: string,
    args?: Record<string, unknown>,
  ) => Promise<T>,
): HostAdapterLike {
  return { request: (endpoint, args) => invoke(endpoint, args) };
}

export interface DirectTransport {
  send<T = unknown>(
    command: string,
    args?: Record<string, unknown>,
    options?: SendOptions,
  ): Promise<TransportOutcome<T>>;
  /** Bulk read: resolves with the raw response bytes. */
  sendBinary(
    command: string,
    args?: Record<string, unknown>,
    options?: SendOptions,
  ): Promise<TransportOutcome<Uint8Array>>;
  /** Byte-input command (attachments): bytes travel raw instead of base64. */
  sendBytes<T = unknown>(
    command: string,
    args: Record<string, unknown>,
    bytes: Uint8Array,
    options?: SendOptions,
  ): Promise<TransportOutcome<T>>;
  attachPort(port: DirectPortLike): void;
  shutdown(): void;
  readonly pendingCount: number;
  readonly droppedFrames: number;
}

export interface DirectTransportDeps {
  readonly port?: DirectPortLike | null;
  readonly host?: HostAdapterLike | null;
  /**
   * Queue port-bound sends until the first port attaches (bounded by each
   * request's deadline/abort) instead of failing `transport_unavailable`.
   * The process singleton enables this so boot callers are not exposed to the
   * core-port transfer; ad-hoc transports keep fail-fast behaviour.
   */
  readonly queueUntilPort?: boolean;
}

const hostNames: ReadonlySet<string> = new Set<string>(hostCommandEndpoints);
const queryNames: ReadonlySet<string> = new Set<string>(queryEndpoints);
const bulkNames: ReadonlySet<string> = new Set<string>(bulkEndpoints);

/** Every code a wire error frame may legitimately carry (contract + local). */
const KNOWN_TRANSPORT_CODES: ReadonlySet<string> = new Set<TransportErrorCode>([
  "conflict",
  "no_vault",
  "lock_poisoned",
  "validation",
  "query",
  "search",
  "plugins",
  "io",
  "workspace",
  "internal",
  "unknown_command",
  "stale_generation",
  "timeout",
  "aborted",
  "shutdown",
  "transport_unavailable",
  "invalid_frame",
  "core_restarted",
]);

/**
 * Validate a wire error payload: known codes pass through, anything else
 * collapses to `internal` with the raw code preserved in the message.
 */
function normalizeWireError(
  rawCode: unknown,
  rawMessage: unknown,
): { code: TransportErrorCode; message: string } {
  const message =
    typeof rawMessage === "string" && rawMessage ? rawMessage : "command failed";
  if (typeof rawCode !== "string" || !rawCode) {
    return { code: "internal", message };
  }
  if (KNOWN_TRANSPORT_CODES.has(rawCode)) {
    return { code: rawCode as TransportErrorCode, message };
  }
  return { code: "internal", message: `${message} (unknown code: ${rawCode})` };
}

/** Byte-input commands served by the coded byte route in Rust. */
export const BYTE_COMMANDS: ReadonlySet<string> = new Set([
  "save_attachment_bytes",
]);

interface PendingRequest {
  readonly endpoint: string;
  readonly generation: number;
  readonly binary: boolean;
  readonly resolve: (outcome: TransportOutcome<never>) => void;
  timer: ReturnType<typeof setTimeout> | null;
  abortListener: (() => void) | null;
  readonly signal?: AbortSignal;
}

export function createDirectTransport(
  deps: DirectTransportDeps = {},
): DirectTransport {
  let port: DirectPortLike | null = deps.port ?? null;
  let closed = false;
  let dropped = 0;
  let nextRequestId = 1;
  const pending = new Map<number, PendingRequest>();
  const hostPending = new Set<{
    readonly endpoint: string;
    finish(outcome: TransportOutcome<never>): void;
  }>();
  const portWaiters = new Set<{
    readonly endpoint: string;
    finish(outcome: TransportOutcome<never> | null): void;
  }>();

  function timed<T>(
    command: string,
    work: Promise<TransportOutcome<T>>,
  ): Promise<TransportOutcome<T>> {
    if (!hasIpcTimingListener()) return work;
    const dispatchMs = performance.now();
    return work.then((outcome) => {
      emitIpcTiming(command, dispatchMs);
      return outcome;
    });
  }

  const transport: DirectTransport = {
    send: (command, args, options) =>
      timed(
        command,
        dispatch(command, args, undefined, options, bulkNames.has(command)),
      ),
    sendBinary: (command, args, options) =>
      timed(
        command,
        dispatch<Uint8Array>(command, args, undefined, options, true),
      ),
    sendBytes: (command, args, bytes, options) =>
      timed(command, dispatch(command, args, bytes, options, false)),
    attachPort: (next) => attach(next),
    shutdown: () => shutdownAll("transport shut down"),
    get pendingCount() {
      return pending.size + hostPending.size + portWaiters.size;
    },
    get droppedFrames() {
      return dropped;
    },
  };

  function failure(
    code: TransportErrorCode,
    endpoint: string,
    message: string,
  ): TransportOutcome<never> {
    return { ok: false, error: { code, endpoint, message } };
  }

  function settle(id: number, outcome: TransportOutcome<never>): void {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.timer !== null) clearTimeout(entry.timer);
    if (entry.abortListener && entry.signal) {
      entry.signal.removeEventListener("abort", entry.abortListener);
    }
    entry.resolve(outcome);
  }

  function shutdownAll(message: string): void {
    closed = true;
    for (const [id, entry] of pending) {
      settle(id, failure("shutdown", entry.endpoint, message));
    }
    for (const entry of hostPending) {
      entry.finish(failure("shutdown", entry.endpoint, message));
    }
    for (const waiter of portWaiters) {
      waiter.finish(failure("shutdown", waiter.endpoint, message));
    }
  }

  /** Wait for the first port attach (`queueUntilPort`), or settle coded. */
  function waitForPort(
    endpoint: string,
    options?: SendOptions,
    remainingMs?: number,
  ): Promise<TransportOutcome<never> | null> {
    return new Promise((resolve) => {
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (outcome: TransportOutcome<never> | null): void => {
        if (finished) return;
        finished = true;
        portWaiters.delete(entry);
        if (timer !== null) clearTimeout(timer);
        options?.signal?.removeEventListener("abort", onAbort);
        resolve(outcome);
      };
      const entry = { endpoint, finish };
      const onAbort = (): void =>
        finish(failure("aborted", endpoint, "request aborted"));
      const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const waitMs = remainingMs ?? timeoutMs;
      if (waitMs > 0) {
        timer = setTimeout(
          () =>
            finish(
              failure(
                "timeout",
                endpoint,
                `timed out after ${waitMs}ms waiting for core port`,
              ),
            ),
          waitMs,
        );
      }
      if (options?.signal?.aborted) {
        finish(failure("aborted", endpoint, "request aborted"));
        return;
      }
      portWaiters.add(entry);
      options?.signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  function onPortMessage(event: { data: unknown }): void {
    let frame;
    try {
      frame = decodeDirectFrame(event.data as ArrayBuffer | ArrayBufferView);
    } catch (error) {
      // A corrupt frame whose header still names a pending request settles
      // that caller with the coded decode error instead of hanging it until
      // its deadline; headerless junk has no caller to settle and is dropped.
      const salvaged =
        error instanceof DirectFrameError
          ? { requestId: error.requestId, generation: error.generation }
          : salvageFrameHeader(event.data);
      const entry = salvaged.requestId
        ? pending.get(salvaged.requestId)
        : undefined;
      if (entry) {
        const currentGeneration = snapshotGeneration();
        const stale =
          salvaged.generation !== entry.generation ||
          salvaged.generation !== currentGeneration;
        settle(
          salvaged.requestId,
          failure(
            stale ? "stale_generation" : "invalid_frame",
            entry.endpoint,
            stale
              ? `stale generation: expected ${currentGeneration}, received ${salvaged.generation}`
              : error instanceof Error
                ? error.message
                : "direct frame undecodable",
          ),
        );
      } else {
        dropped++;
      }
      return;
    }
    const entry = pending.get(frame.requestId);
    if (!entry) {
      dropped++;
      return;
    }
    const currentGeneration = snapshotGeneration();
    if (frame.generation !== currentGeneration) {
      settle(
        frame.requestId,
        failure(
          "stale_generation",
          entry.endpoint,
          `stale generation: expected ${currentGeneration}, received ${frame.generation}`,
        ),
      );
      return;
    }
    if (frame.kind === DirectFrameKind.Error) {
      const payload = frame.json as {
        code?: unknown;
        message?: unknown;
      } | null;
      const { code, message } = normalizeWireError(
        payload?.code,
        payload?.message,
      );
      settle(frame.requestId, failure(code, entry.endpoint, message));
      return;
    }
    if (frame.kind !== DirectFrameKind.Response) {
      settle(
        frame.requestId,
        failure(
          "invalid_frame",
          entry.endpoint,
          `unexpected frame kind: ${frame.kind}`,
        ),
      );
      return;
    }
    settle(frame.requestId, {
      ok: true,
      value: (entry.binary ? frame.binary : frame.json) as never,
    });
  }

  function attach(next: DirectPortLike): void {
    if (port && port !== next) {
      const previous = port;
      previous.onmessage = null;
      previous.onclose = null;
      for (const [id, entry] of pending) {
        settle(id, failure("core_restarted", entry.endpoint, "core restarted"));
      }
      advanceGeneration();
    }
    port = next;
    port.onmessage = onPortMessage;
    port.onclose = () => {
      if (port !== next) return;
      port = null;
      for (const [id, entry] of pending) {
        settle(id, failure("shutdown", entry.endpoint, "core port closed"));
      }
    };
    port.start?.();
    for (const waiter of portWaiters) waiter.finish(null);
  }

  if (port) attach(port);

  function settleAfterDeadline<T>(
    endpoint: string,
    work: Promise<unknown>,
    options?: SendOptions,
  ): Promise<TransportOutcome<T>> {
    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    return new Promise<TransportOutcome<T>>((resolve) => {
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const entry = {
        endpoint,
        finish: (outcome: TransportOutcome<never>): void => {
          finish(outcome as TransportOutcome<T>);
        },
      };
      const finish = (outcome: TransportOutcome<T>): void => {
        if (finished) return;
        finished = true;
        hostPending.delete(entry);
        if (timer !== null) clearTimeout(timer);
        options?.signal?.removeEventListener("abort", onAbort);
        resolve(outcome);
      };
      const onAbort = (): void =>
        finish(failure("aborted", endpoint, "request aborted"));
      timer =
        timeoutMs > 0
          ? setTimeout(
              () =>
                finish(
                  failure(
                    "timeout",
                    endpoint,
                    `timed out after ${timeoutMs}ms`,
                  ),
                ),
              timeoutMs,
            )
          : null;
      work.then(
        (value) => finish({ ok: true, value: value as T }),
        (cause) =>
          finish(
            failure(
              "internal",
              endpoint,
              cause instanceof Error ? cause.message : String(cause),
            ),
          ),
      );
      if (options?.signal?.aborted) {
        finish(failure("aborted", endpoint, "request aborted"));
        return;
      }
      hostPending.add(entry);
      if (options?.signal) {
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }

  async function dispatch<T>(
    command: string,
    args: Record<string, unknown> | undefined,
    bytes: Uint8Array | undefined,
    options: SendOptions | undefined,
    binary: boolean,
  ): Promise<TransportOutcome<T>> {
    if (closed) return failure("shutdown", command, "transport shut down");
    if (options?.signal?.aborted) {
      return failure("aborted", command, "request aborted");
    }
    // One absolute deadline from entry: queue wait and pending wait share it.
    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : null;
    const remainingMs = (): number =>
      deadline === null ? timeoutMs : Math.max(0, deadline - Date.now());
    if (hostNames.has(command)) {
      if (!deps.host) {
        return failure(
          "transport_unavailable",
          command,
          `no host adapter for '${command}'`,
        );
      }
      // Async wrapper: a synchronously throwing adapter becomes a rejected
      // work promise, settled as a coded outcome by settleAfterDeadline.
      const host = deps.host;
      return settleAfterDeadline<T>(
        command,
        (async () => host.request(command, args))(),
        options,
      );
    }
    const byteCommand = bytes !== undefined;
    if (!byteCommand && !queryNames.has(command) && !bulkNames.has(command)) {
      return failure("unknown_command", command, `unknown command: ${command}`);
    }
    if (byteCommand && !BYTE_COMMANDS.has(command)) {
      return failure("unknown_command", command, `unknown command: ${command}`);
    }
    if (!port && deps.queueUntilPort) {
      const queued = await waitForPort(command, options, remainingMs());
      if (queued) return queued;
      if (closed) return failure("shutdown", command, "transport shut down");
      if (options?.signal?.aborted) {
        return failure("aborted", command, "request aborted");
      }
      if (deadline !== null && Date.now() >= deadline) {
        return failure("timeout", command, `timed out after ${timeoutMs}ms`);
      }
    }
    if (!port) {
      return failure(
        "transport_unavailable",
        command,
        `no core port for '${command}'`,
      );
    }
    const generation = snapshotGeneration();
    const requestId = nextRequestId++;
    return new Promise<TransportOutcome<T>>((resolve) => {
      if (deadline !== null && remainingMs() <= 0) {
        resolve(failure("timeout", command, `timed out after ${timeoutMs}ms`));
        return;
      }
      const entry: PendingRequest = {
        endpoint: command,
        generation,
        binary,
        resolve: resolve as (outcome: TransportOutcome<never>) => void,
        timer: null,
        abortListener: null,
        signal: options?.signal,
      };
      if (options?.signal) {
        entry.abortListener = () =>
          settle(requestId, failure("aborted", command, "request aborted"));
        options.signal.addEventListener("abort", entry.abortListener, {
          once: true,
        });
      }
      if (deadline !== null) {
        entry.timer = setTimeout(
          () =>
            settle(
              requestId,
              failure("timeout", command, `timed out after ${timeoutMs}ms`),
            ),
          remainingMs(),
        );
      }
      pending.set(requestId, entry);
      try {
        port?.postMessage(
          encodeDirectRequest(requestId, command, args, generation, bytes),
        );
      } catch (cause) {
        settle(
          requestId,
          failure(
            "transport_unavailable",
            command,
            cause instanceof Error ? cause.message : String(cause),
          ),
        );
      }
    });
  }

  return transport;
}
