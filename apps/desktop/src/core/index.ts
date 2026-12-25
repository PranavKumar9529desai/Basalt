/**
 * Native core host process.
 *
 * Runs the Rust addon in a `utilityProcess` so domain compute never shares the
 * Electron main loop (ADR-091 §1): main keeps lifecycle, dialogs, and the
 * asset protocol; this process owns indexing, search, snapshots, and events.
 *
 * On the direct v5 `MessagePort`, Core is a byte forwarder: Rust parses,
 * validates, dispatches, catches panics, and serializes framed responses.
 */
import {
  DIRECT_FRAME_HEADER_BYTES,
  encodeDirectEvent,
} from "@workspace/platform/direct-wire";
import { loadAddon, type CoreAddon } from "./addon";

interface LifecycleNotice {
  kind?: unknown;
  path?: unknown;
}

interface FramedCoreAddon extends CoreAddon {
  invokeFramed(frame: Buffer): Promise<Buffer>;
  setFrameEmitter(
    callback: (error: Error | null, frame: Buffer) => void,
  ): void;
  setLifecycleEmitter(
    callback: (error: Error | null, notice: LifecycleNotice) => void,
  ): void;
  setPluginEventEmitter(
    callback: (
      error: Error | null,
      envelope: { event: string; payload: unknown },
    ) => void,
  ): void;
  setCorePortAttached(attached: boolean): void;
}

interface ParentMessage {
  type: "core-port" | "rpc" | "trim" | "stats" | "set-stats";
  id?: number;
  command?: string;
  payload?: unknown;
  enabled?: boolean;
}

type PortMessageListener = (event: { data: unknown }) => void;

interface CorePort {
  on(event: "message", listener: PortMessageListener): void;
  off?(event: "message", listener: PortMessageListener): void;
  removeListener?(event: "message", listener: PortMessageListener): void;
  removeAllListeners?(event?: string): void;
  close?(): void;
  start(): void;
  postMessage(message: unknown): void;
}

// argv[2] is the addon path and argv[3] the host's userData dir. The addon
// mirrors the GPU preference into that directory for the next boot; it reads it
// from the environment, so publish it before `initApp()` runs.
const hostUserData = process.argv[3];
if (hostUserData) process.env.BASALT_USER_DATA_DIR = hostUserData;

const addon = loadAddon() as FramedCoreAddon;
if (typeof addon.invokeFramed !== "function") {
  throw new Error(
    "[Core] native addon missing v5 invokeFramed export; rebuild basalt-napi",
  );
}
console.log(addon.initApp());

const parentPort = process.parentPort;

function reply(message: Record<string, unknown>): void {
  parentPort.postMessage(message);
}

function toFrameBuffer(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  // Pass an empty buffer so Rust replies with a v5 `invalid_frame` error frame.
  return Buffer.alloc(0);
}

const PRE_ATTACH_LIMIT = 64;

let activePort: CorePort | null = null;
let activePortListener: PortMessageListener | null = null;
/** Fallback byte buffer for an event callback that beats the first port. */
let preAttachFrames: Buffer[] = [];
let preAttachOverflowed = false;
let lastFrameCoreInstanceId = 0;
let lastFrameVaultEpoch = 0;

function rememberFrameIdentity(bytes: Buffer): void {
  if (bytes.byteLength < DIRECT_FRAME_HEADER_BYTES) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  lastFrameCoreInstanceId = view.getUint32(12, true);
  lastFrameVaultEpoch = view.getUint32(16, true);
}

function deliverEventFrame(bytes: Buffer): void {
  rememberFrameIdentity(bytes);
  if (activePort) {
    activePort.postMessage(bytes);
    return;
  }
  if (preAttachFrames.length >= PRE_ATTACH_LIMIT) {
    preAttachFrames.shift();
    preAttachOverflowed = true;
  }
  preAttachFrames.push(bytes);
}

function flushPreAttachFrames(port: CorePort): void {
  if (preAttachOverflowed) {
    preAttachOverflowed = false;
    port.postMessage(
      Buffer.from(
        encodeDirectEvent(
          lastFrameCoreInstanceId,
          lastFrameVaultEpoch,
          "vault:reset",
          { reason: "event-overflow" },
        ),
      ),
    );
  }
  if (preAttachFrames.length === 0) return;
  const frames = preAttachFrames;
  preAttachFrames = [];
  for (const frame of frames) port.postMessage(frame);
}

function detachPort(port: CorePort): void {
  if (activePortListener) {
    if (typeof port.off === "function") {
      port.off("message", activePortListener);
    } else if (typeof port.removeListener === "function") {
      port.removeListener("message", activePortListener);
    } else {
      port.removeAllListeners?.("message");
    }
  }
  activePortListener = null;
  try {
    port.close?.();
  } catch {
    // Already closed by the peer/HMR reload.
  }
}

/** Replace the active renderer port (initial attach or HMR/reload). */
function attachCorePort(port: CorePort): void {
  if (activePort) {
    // Detach the old port first; late frames/responses from it are rejected.
    addon.setCorePortAttached(false);
    const previous = activePort;
    activePort = null;
    detachPort(previous);
  }
  activePort = port;
  const listener: PortMessageListener = (message) => {
    if (activePort !== port) return;
    void serveFrame(port, message.data);
  };
  activePortListener = listener;
  port.on("message", listener);
  port.start();
  flushPreAttachFrames(port);
  // Attaching replays Rust's bounded pre-attach buffer + latest stage in order.
  addon.setCorePortAttached(true);
}

// Forward raw bytes to Rust and post the framed response back unchanged.
// Frames post as structured clones because Electron's `MessagePortMain`
// transfer list only accepts other ports.
async function serveFrame(port: CorePort, data: unknown): Promise<void> {
  const frame = await addon.invokeFramed(toFrameBuffer(data));
  if (activePort !== port) {
    // A response completing after HMR/port replacement belongs to the old
    // listener; skip it so it cannot reach the new port.
    return;
  }
  if (process.env.BASALT_DEBUG_IPC) {
    const bytes = Math.max(0, frame.length - DIRECT_FRAME_HEADER_BYTES);
    console.log(`[Core] port frame ${bytes}B`);
  }
  port.postMessage(frame);
}

parentPort.on("message", (event) => {
  const data = event.data as ParentMessage | undefined;
  if (!data) return;

  switch (data.type) {
    case "core-port": {
      const port = event.ports?.[0] as unknown as CorePort | undefined;
      if (!port) return;
      attachCorePort(port);
      return;
    }
    case "rpc": {
      const id = data.id;
      void addon
        .invoke(data.command ?? "", data.payload ?? {})
        .then((result) => {
          reply({ type: "rpc-result", id, ok: true, result });
        })
        .catch((error: unknown) =>
          reply({ type: "rpc-result", id, ok: false, error: String(error) }),
        );
      return;
    }
    case "trim":
      addon.trimMemory();
      return;
    case "stats":
      reply({
        type: "stats-result",
        id: data.id,
        ok: true,
        result: addon.ipcStats(),
      });
      return;
    case "set-stats":
      addon.setIpcStatsEnabled(Boolean(data.enabled));
      return;
  }
});

// Framed Rust events travel the direct port as raw buffers; Core forwards
// bytes untouched. Main receives only explicit lifecycle notices plus the
// legacy plugin-topic relay (the unowned plugin bridge still uses preload IPC).
addon.setFrameEmitter((error, frame) => {
  if (error) {
    console.error("[Core] frame emitter error:", error);
    return;
  }
  deliverEventFrame(toFrameBuffer(frame));
});

addon.setLifecycleEmitter((error, notice) => {
  if (error) {
    console.error("[Core] lifecycle emitter error:", error);
    return;
  }
  if (notice?.kind === "active-vault") {
    reply({
      type: "active-vault",
      path: typeof notice.path === "string" ? notice.path : null,
    });
    return;
  }
  if (notice?.kind === "indexing-complete") {
    reply({ type: "indexing-complete" });
  }
});

addon.setPluginEventEmitter((error, envelope) => {
  if (error) {
    console.error("[Core] plugin event emitter error:", error);
    return;
  }
  if (!envelope || typeof envelope.event !== "string") return;
  parentPort.postMessage({
    type: "plugin-event",
    event: envelope.event,
    payload: envelope.payload,
  });
});

parentPort.postMessage({ type: "ready" });
