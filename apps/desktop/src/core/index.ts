/**
 * Native core host process.
 *
 * Runs the Rust addon in a `utilityProcess` so domain compute never shares the
 * Electron main loop (ADR-091 §1): main keeps lifecycle, dialogs, and the
 * asset protocol; this process owns indexing, search, snapshots, and events.
 *
 * On the direct v5 `MessagePort`, Core is a byte forwarder: Rust parses,
 * validates, dispatches, catches panics, and serializes framed responses. The
 * port bridge keeps event frames and RPC responses FIFO ordered on the shared
 * port without serializing handler dispatch (reentrant prompt replies).
 */
import {
  DIRECT_FRAME_HEADER_BYTES,
  encodeDirectError,
  encodeDirectEvent,
} from "@workspace/platform/direct-wire";
import {
  createCorePortBridge,
  type CorePortLike,
} from "@workspace/platform/core-port";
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

const bridge = createCorePortBridge<Buffer>({
  invokeFramed: (frame) => addon.invokeFramed(toFrameBuffer(frame)),
  normalizeInbound: (data) => toFrameBuffer(data),
  encodeReset: (coreInstanceId, vaultEpoch, reason) =>
    Buffer.from(
      encodeDirectEvent(coreInstanceId, vaultEpoch, "vault:reset", { reason }),
    ),
  encodeError: (requestId, coreInstanceId, vaultEpoch, code, message) =>
    Buffer.from(
      encodeDirectError(
        requestId,
        coreInstanceId,
        vaultEpoch,
        code,
        message,
      ),
    ),
  onPortAttached: (attached) => addon.setCorePortAttached(attached),
  onFrameError: (error) => console.error("[Core] frame bridge error:", error),
  onResponseFrame: (frame) => {
    if (process.env.BASALT_DEBUG_IPC) {
      const bytes = Math.max(0, frame.length - DIRECT_FRAME_HEADER_BYTES);
      console.log(`[Core] port frame ${bytes}B`);
    }
  },
});

parentPort.on("message", (event) => {
  const data = event.data as ParentMessage | undefined;
  if (!data) return;

  switch (data.type) {
    case "core-port": {
      const port = event.ports?.[0] as unknown as CorePortLike<Buffer> | undefined;
      if (!port) return;
      bridge.attachPort(port);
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
  bridge.deliverEventFrame(toFrameBuffer(frame));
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
