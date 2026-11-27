/**
 * Renderer end of the core port.
 *
 * The renderer talks to the Rust core over one `MessagePort` instead of routing
 * bulk bytes through `ipcMain.handle` (request/response, no streaming, every
 * byte through main). The port is created in the core process and handed over
 * by the preload after a `core-ready` signal, because `window.postMessage` is
 * not queued for a listener that has not attached yet.
 *
 * A core restart replaces the port; in-flight requests are rejected so callers
 * retry against the new process instead of hanging on a dead channel.
 *
 * Bulk responses resolve with a `Uint8Array` **view** into the received buffer
 * — no copy, and every binary decoder in the app already accepts views.
 */
import type { BulkEndpoint } from "./generated/core-contract";
import { emitIpcTiming, hasIpcTimingListener } from "./ipcTiming";
import { FrameKind, decodeFrame, encodeCommandRequest } from "./wire/frame";

interface PendingRequest {
  resolve: (payload: Uint8Array) => void;
  reject: (error: Error) => void;
}

const PORT_MESSAGE = "basalt:core-port";
const READY_MESSAGE = "basalt:core-ready";

let activePort: MessagePort | null = null;
let portWaiters: Array<(port: MessagePort) => void> = [];
let listening = false;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();

const decoder = new TextDecoder();

function rejectAll(reason: string): void {
  for (const [id, entry] of pending) {
    pending.delete(id);
    entry.reject(new Error(reason));
  }
}

function attachPort(port: MessagePort): void {
  port.onmessage = (event: MessageEvent) => {
    let frame;
    try {
      frame = decodeFrame(event.data as ArrayBuffer | ArrayBufferView);
    } catch (error) {
      rejectAll(error instanceof Error ? error.message : String(error));
      return;
    }
    const entry = pending.get(frame.requestId);
    if (!entry) return;
    pending.delete(frame.requestId);
    if (frame.kind === FrameKind.Error) {
      entry.reject(new Error(decoder.decode(frame.payload)));
    } else {
      entry.resolve(frame.payload);
    }
  };
  // Electron adds a `close` event to MessagePort; the DOM lib does not type it.
  (port as MessagePort & { onclose: (() => void) | null }).onclose = () => {
    if (activePort === port) activePort = null;
    rejectAll("core port closed");
  };
  port.start();
}

function acceptPort(port: MessagePort): void {
  if (activePort && activePort !== port) {
    const previous = activePort;
    // Detach first: `close()` fires Electron's close event, and that handler
    // would otherwise reject with "core port closed" before the restart error.
    (previous as MessagePort & { onclose: (() => void) | null }).onclose = null;
    previous.close();
    rejectAll("core restarted");
  }
  activePort = port;
  attachPort(port);
  const waiters = portWaiters;
  portWaiters = [];
  for (const resolve of waiters) resolve(port);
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
  const { promise, resolve } = Promise.withResolvers<MessagePort>();
  portWaiters.push(resolve);
  window.postMessage(READY_MESSAGE, "*");
  return promise;
}

/** Fetch a binary snapshot from the core. Resolves with a view, not a copy. */
export async function coreBulk(command: BulkEndpoint): Promise<Uint8Array> {
  const dispatchMs = hasIpcTimingListener() ? performance.now() : 0;
  const port = await getPort();
  const requestId = nextRequestId++;
  const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>();
  pending.set(requestId, { resolve, reject });
  port.postMessage(encodeCommandRequest(requestId, command));
  const payload = await promise;
  if (dispatchMs > 0) emitIpcTiming(command, dispatchMs);
  return payload;
}

