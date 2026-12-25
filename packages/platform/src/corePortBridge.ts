/**
 * Core-side direct-port bridge (ADR-0153): forwards renderer request frames to
 * the native addon, streams Rust event frames, and keeps the outbound frame
 * stream ordered on the shared port.
 *
 * Ordering rules:
 * - RPC responses are posted in request-arrival order, even when a later
 *   handler finishes first. Requests are still dispatched concurrently so
 *   reentrant commands (e.g. `plugin_ui_prompt_result` answering a plugin
 *   prompt emitted by an in-flight command) cannot deadlock.
 * - Event frames are forwarded as soon as Rust emits them, without waiting
 *   behind a pending RPC response (a UI-blocking event reaches the renderer
 *   while its triggering command is still running).
 * - Every outbound frame goes through one synchronous FIFO queue per port;
 *   reentrant enqueues during `postMessage` append behind the current frame
 *   without recursion or reordering.
 */
import {
  salvageFrameHeader,
  type FrameIdentity,
} from "./wire/directFrame";

export type CorePortMessageListener = (message: { data: unknown }) => void;

/** Minimal structural port; Electron's `MessagePortMain` satisfies it. */
export interface CorePortLike<F extends Uint8Array = Uint8Array> {
  on(event: "message", listener: CorePortMessageListener): void;
  off?(event: "message", listener: CorePortMessageListener): void;
  removeListener?(event: "message", listener: CorePortMessageListener): void;
  removeAllListeners?(event?: string): void;
  close?(): void;
  start(): void;
  postMessage(message: F): void;
}

export interface CorePortBridgeOptions<F extends Uint8Array> {
  invokeFramed(frame: Uint8Array): Promise<F>;
  encodeReset(coreInstanceId: number, vaultEpoch: number, reason: string): F;
  encodeError?(
    requestId: number,
    coreInstanceId: number,
    vaultEpoch: number,
    code: string,
    message: string,
  ): F;
  normalizeInbound?(data: unknown): Uint8Array;
  onPortAttached?(attached: boolean): void;
  onFrameError?(error: unknown): void;
  onResponseFrame?(frame: F): void;
  preAttachLimit?: number;
}

export interface CorePortBridge<F extends Uint8Array> {
  attachPort(port: CorePortLike<F>): void;
  deliverEventFrame(frame: F): void;
}

interface PortSession<F extends Uint8Array> {
  readonly port: CorePortLike<F>;
  active: boolean;
  listener: CorePortMessageListener | null;
  readonly queue: F[];
  draining: boolean;
  nextSequence: number;
  nextCommit: number;
  readonly responses: Map<number, F | null>;
}

const DEFAULT_PRE_ATTACH_LIMIT = 64;

function defaultNormalizeInbound(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(
      data.buffer,
      data.byteOffset,
      data.byteLength,
    );
  }
  return new Uint8Array(0);
}

export function createCorePortBridge<F extends Uint8Array>(
  options: CorePortBridgeOptions<F>,
): CorePortBridge<F> {
  const normalizeInbound =
    options.normalizeInbound ?? defaultNormalizeInbound;
  const preAttachLimit =
    options.preAttachLimit ?? DEFAULT_PRE_ATTACH_LIMIT;

  let activeSession: PortSession<F> | null = null;
  let preAttachFrames: F[] = [];
  let preAttachOverflowed = false;
  let lastFrameCoreInstanceId = 0;
  let lastFrameVaultEpoch = 0;

  function rememberFrameIdentity(frame: Uint8Array): void {
    if (frame.byteLength < 32) return;
    const view = new DataView(
      frame.buffer,
      frame.byteOffset,
      frame.byteLength,
    );
    lastFrameCoreInstanceId = view.getUint32(12, true);
    lastFrameVaultEpoch = view.getUint32(16, true);
  }

  function drain(session: PortSession<F>): void {
    if (session.draining) return;
    session.draining = true;
    try {
      while (session.active && session.queue.length > 0) {
        const frame = session.queue.shift()!;
        try {
          session.port.postMessage(frame);
        } catch (error) {
          options.onFrameError?.(error);
        }
      }
      if (!session.active) session.queue.length = 0;
    } finally {
      session.draining = false;
    }
  }

  function enqueue(session: PortSession<F>, frame: F): void {
    if (!session.active) return;
    session.queue.push(frame);
    drain(session);
  }

  function flushReadyResponses(session: PortSession<F>): void {
    while (session.active && session.responses.has(session.nextCommit)) {
      const sequence = session.nextCommit;
      const frame = session.responses.get(sequence) ?? null;
      session.responses.delete(sequence);
      session.nextCommit = sequence + 1;
      if (frame === null) continue;
      options.onResponseFrame?.(frame);
      enqueue(session, frame);
    }
  }

  function errorFrameFor(
    inbound: Uint8Array,
    error: unknown,
  ): F | null {
    const encodeError = options.encodeError;
    if (!encodeError) return null;
    const identity: FrameIdentity = salvageFrameHeader(inbound);
    const message =
      error instanceof Error ? error.message : String(error);
    try {
      return encodeError(
        identity.requestId,
        identity.coreInstanceId,
        identity.vaultEpoch,
        "internal",
        message,
      );
    } catch {
      return null;
    }
  }

  function dispatchRequest(
    session: PortSession<F>,
    data: unknown,
  ): void {
    const sequence = session.nextSequence++;
    const inbound = normalizeInbound(data);
    let pending: Promise<F | null>;
    try {
      pending = options.invokeFramed(inbound).then(
        (frame) => frame,
        (error: unknown) => {
          options.onFrameError?.(error);
          return errorFrameFor(inbound, error);
        },
      );
    } catch (error) {
      options.onFrameError?.(error);
      pending = Promise.resolve(errorFrameFor(inbound, error));
    }
    void pending.then((frame) => {
      if (activeSession !== session || !session.active) return;
      session.responses.set(sequence, frame);
      flushReadyResponses(session);
    });
  }

  function encodePreAttachReset(): F {
    return options.encodeReset(
      lastFrameCoreInstanceId,
      lastFrameVaultEpoch,
      "event-overflow",
    );
  }

  function flushPreAttachFrames(session: PortSession<F>): void {
    if (preAttachOverflowed) {
      preAttachOverflowed = false;
      try {
        enqueue(session, encodePreAttachReset());
      } catch (error) {
        options.onFrameError?.(error);
      }
    }
    if (preAttachFrames.length === 0) return;
    const frames = preAttachFrames;
    preAttachFrames = [];
    for (const frame of frames) enqueue(session, frame);
  }

  function detachSession(session: PortSession<F>): void {
    session.active = false;
    session.queue.length = 0;
    session.responses.clear();
    const listener = session.listener;
    if (listener) {
      if (typeof session.port.off === "function") {
        session.port.off("message", listener);
      } else if (typeof session.port.removeListener === "function") {
        session.port.removeListener("message", listener);
      } else {
        session.port.removeAllListeners?.("message");
      }
    }
    session.listener = null;
    try {
      session.port.close?.();
    } catch {
      // Already closed by the peer/HMR reload.
    }
  }

  function attachPort(port: CorePortLike<F>): void {
    if (activeSession) {
      options.onPortAttached?.(false);
      const previous = activeSession;
      activeSession = null;
      detachSession(previous);
    }
    const session: PortSession<F> = {
      port,
      active: true,
      listener: null,
      queue: [],
      draining: false,
      nextSequence: 0,
      nextCommit: 0,
      responses: new Map(),
    };
    const listener: CorePortMessageListener = (message) => {
      if (activeSession !== session || !session.active) return;
      dispatchRequest(session, message.data);
    };
    session.listener = listener;
    port.on("message", listener);
    activeSession = session;
    port.start();
    flushPreAttachFrames(session);
    // Attaching replays Rust's bounded pre-attach buffer + latest stage in order.
    options.onPortAttached?.(true);
  }

  function deliverEventFrame(frame: F): void {
    rememberFrameIdentity(frame);
    const session = activeSession;
    if (session && session.active) {
      enqueue(session, frame);
      return;
    }
    if (preAttachFrames.length >= preAttachLimit) {
      preAttachFrames.shift();
      preAttachOverflowed = true;
    }
    preAttachFrames.push(frame);
  }

  return { attachPort, deliverEventFrame };
}
