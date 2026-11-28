/**
 * Renderer end of the core port.
 *
 * The renderer talks to the Rust core over one `MessagePort` instead of routing
 * bulk bytes through `ipcMain.handle` (request/response, no streaming, every
 * byte through main). The port is created in the core process and handed over
 * by the preload after a `core-ready` signal, because `window.postMessage` is
 * not queued for a listener that has not attached yet.
 *
 * Every request carries the generation active at dispatch time. A response
 * stamped with the superseded generation is rejected before its bytes return.
 * A core restart settles both in-flight requests and pending port waiters.
 *
 * Bulk responses resolve with a `Uint8Array` **view** into the received buffer
 * — no copy, and every binary decoder in the app already accepts views.
 */
import { snapshotGeneration } from "./generation";
import type { BulkEndpoint } from "./generated/core-contract";
import { emitIpcTiming, hasIpcTimingListener } from "./ipcTiming";
import { FrameKind, decodeFrame, encodeCommandRequest } from "./wire/frame";

export class CoreRestartedError extends Error {
  readonly code = "core_restarted" as const;

  constructor() {
    super("core restarted");
    this.name = "CoreRestartedError";
  }
}

export class StaleGenerationError extends Error {
  readonly code = "stale_generation" as const;

  constructor(
    readonly expected: number,
    readonly received: number,
  ) {
    super(`stale generation: expected ${expected}, received ${received}`);
    this.name = "StaleGenerationError";
  }
}

interface PendingRequest {
  resolve: (payload: Uint8Array) => void;
  reject: (error: Error) => void;
}

interface PortWaiter {
  resolve: (port: MessagePort) => void;
  reject: (error: Error) => void;
}

const PORT_MESSAGE = "basalt:core-port";
const READY_MESSAGE = "basalt:core-ready";

let activePort: MessagePort | null = null;
let portWaiters: PortWaiter[] = [];
let listening = false;
let portEverAttached = false;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();

const decoder = new TextDecoder();

function rejectAll(error: Error): void {
  for (const [id, entry] of pending) {
    pending.delete(id);
    entry.reject(error);
  }
}

function rejectWaiters(error: Error): void {
  const waiters = portWaiters;
  portWaiters = [];
  for (const waiter of waiters) waiter.reject(error);
}

function attachPort(port: MessagePort): void {
  port.onmessage = (event: MessageEvent) => {
    let frame;
    try {
      frame = decodeFrame(event.data as ArrayBuffer | ArrayBufferView);
    } catch (error) {
      rejectAll(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const entry = pending.get(frame.requestId);
    if (!entry) return;
    pending.delete(frame.requestId);
    if (frame.generation !== snapshotGeneration()) {
      entry.reject(
        new StaleGenerationError(snapshotGeneration(), frame.generation),
      );
      return;
    }
    if (frame.kind === FrameKind.Error) {
      entry.reject(new Error(decoder.decode(frame.payload)));
    } else {
      entry.resolve(frame.payload);
    }
  };
  // Electron adds a `close` event to MessagePort; the DOM lib does not type it.
  (port as MessagePort & { onclose: (() => void) | null }).onclose = () => {
    if (activePort === port) activePort = null;
    rejectAll(new CoreRestartedError());
    rejectWaiters(new CoreRestartedError());
  };
  port.start();
}

function acceptPort(port: MessagePort): void {
  const restarting = portEverAttached;
  portEverAttached = true;
  if (activePort && activePort !== port) {
    const previous = activePort;
    // Detach first: `close()` fires Electron's close event, and that handler
    // would otherwise reject with a premature error before the restart one.
    (previous as MessagePort & { onclose: (() => void) | null }).onclose = null;
    previous.close();
  }
  if (restarting) {
    rejectAll(new CoreRestartedError());
    rejectWaiters(new CoreRestartedError());
  }
  activePort = port;
  attachPort(port);
  if (!restarting) {
    const waiters = portWaiters;
    portWaiters = [];
    for (const waiter of waiters) waiter.resolve(port);
  }
}

function listenForPort(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data !== PORT_MESSAGE) return;
    const port = event.ports?.[0];
    if (port) acceptPort(port);
  });
}

function getPort(): Promise<MessagePort> {
  listenForPort();
  if (activePort) return Promise.resolve(activePort);
  if (typeof window === "undefined") {
    return Promise.reject(new Error("[Platform] no window: core port unavailable"));
  }
  const { promise, resolve, reject } = Promise.withResolvers<MessagePort>();
  portWaiters.push({ resolve, reject });
  window.postMessage(READY_MESSAGE, "*");
  return promise;
}

/** Fetch a binary snapshot from the core at one generation. */
export async function coreBulk(
  command: BulkEndpoint,
  generation: number,
): Promise<Uint8Array> {
  const dispatchMs = hasIpcTimingListener() ? performance.now() : 0;
  const port = await getPort();
  const requestId = nextRequestId++;
  const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>();
  pending.set(requestId, { resolve, reject });
  port.postMessage(encodeCommandRequest(requestId, command, generation));
  const payload = await promise;
  if (dispatchMs > 0) emitIpcTiming(command, dispatchMs);
  return payload;
}
