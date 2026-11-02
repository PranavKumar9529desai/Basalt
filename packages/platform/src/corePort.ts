/**
 * Renderer end of the core port.
 *
 * The renderer talks to the Rust core over one `MessagePort` instead of routing
 * bulk bytes through `ipcMain.handle` (request/response, no streaming, every
 * byte through main). The port is created in main and handed over by the
 * preload after a `core-ready` signal, because `window.postMessage` is not
 * queued for a listener that has not attached yet.
 *
 * Bulk results are the only traffic here today; control calls still use
 * `invoke`. Responses resolve with a `Uint8Array` **view** into the received
 * buffer — no copy, and every binary decoder in the app already accepts views.
 */
import {
  FrameKind,
  decodeFrame,
  encodeCommandRequest,
} from "./wire/frame";

interface PendingRequest {
  resolve: (payload: Uint8Array) => void;
  reject: (error: Error) => void;
}

const PORT_MESSAGE = "basalt:core-port";
const READY_MESSAGE = "basalt:core-ready";

let portPromise: Promise<MessagePort> | null = null;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();

const decoder = new TextDecoder();

function attachPort(port: MessagePort): void {
  port.onmessage = (event: MessageEvent) => {
    let frame;
    try {
      frame = decodeFrame(event.data as ArrayBuffer | ArrayBufferView);
    } catch (error) {
      // A malformed frame cannot be attributed to a request id; fail all
      // waiters rather than leaving promises pending forever.
      const failure = error instanceof Error ? error : new Error(String(error));
      for (const [id, entry] of pending) {
        pending.delete(id);
        entry.reject(failure);
      }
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
  port.start();
}

function connectCore(): Promise<MessagePort> {
  if (portPromise) return portPromise;
  if (typeof window === "undefined") {
    return Promise.reject(new Error("[Platform] no window: core port unavailable"));
  }

  const { promise, resolve } = Promise.withResolvers<MessagePort>();
  const onMessage = (event: MessageEvent) => {
    if (event.source !== window || event.data !== PORT_MESSAGE) return;
    const port = event.ports?.[0];
    if (!port) return;
    window.removeEventListener("message", onMessage);
    attachPort(port);
    resolve(port);
  };
  window.addEventListener("message", onMessage);
  window.postMessage(READY_MESSAGE, "*");
  portPromise = promise;
  return promise;
}

/** Fetch a binary snapshot from the core. Resolves with a view, not a copy. */
export async function coreBulk(command: string): Promise<Uint8Array> {
  const port = await connectCore();
  const requestId = nextRequestId++;
  const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>();
  pending.set(requestId, { resolve, reject });
  port.postMessage(encodeCommandRequest(requestId, command));
  return promise;
}

/** Test seam: drop the cached port and in-flight requests. */
export function resetCorePortForTests(): void {
  portPromise = null;
  pending.clear();
}
