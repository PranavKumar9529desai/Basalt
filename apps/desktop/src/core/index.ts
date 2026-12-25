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
import { DIRECT_FRAME_HEADER_BYTES } from "@workspace/platform/direct-wire";
import { loadAddon, type CoreAddon } from "./addon";

interface FramedCoreAddon extends CoreAddon {
  invokeFramed(frame: Buffer): Promise<Buffer>;
}

interface ParentMessage {
  type: "core-port" | "rpc" | "trim" | "stats" | "set-stats";
  id?: number;
  command?: string;
  payload?: unknown;
  enabled?: boolean;
}

interface CorePort {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  start(): void;
  postMessage(message: unknown): void;
}

const LIFECYCLE_ACTIVE_VAULT_EVENT = "lifecycle::active-vault";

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

// Forward raw bytes to Rust and post the framed response back unchanged.
// Frames post as structured clones because Electron's `MessagePortMain`
// transfer list only accepts other ports.
async function serveFrame(port: CorePort, data: unknown): Promise<void> {
  const frame = await addon.invokeFramed(toFrameBuffer(data));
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
      port.on("message", (message) => {
        void serveFrame(port, message.data);
      });
      port.start();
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

// Events are coalesced upstream; main forwards them to `webContents.send`.
// Active-vault lifecycle announcements stay on Main's control channel.
addon.setEventEmitter((error, envelope) => {
  if (error) {
    console.error("[Core] event emitter error:", error);
    return;
  }
  if (envelope.event === LIFECYCLE_ACTIVE_VAULT_EVENT) {
    const payload = envelope.payload as { path?: unknown } | null | undefined;
    reply({
      type: "active-vault",
      path: typeof payload?.path === "string" ? payload.path : null,
    });
    return;
  }
  parentPort.postMessage({
    type: "event",
    event: envelope.event,
    payload: envelope.payload,
  });
});

parentPort.postMessage({ type: "ready" });
