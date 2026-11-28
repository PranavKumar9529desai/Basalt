/**
 * Native core host process.
 *
 * Runs the Rust addon in a `utilityProcess` so domain compute never shares the
 * Electron main loop (ADR-091 §1): main keeps lifecycle, dialogs, and the
 * asset protocol; this process owns indexing, search, snapshots, and events.
 *
 * Two channels:
 * - `process.parentPort` — control RPC from main (JSON + binary results) and
 *   the one-time transfer of the renderer port.
 * - the transferred `MessagePort` — renderer ↔ core bulk frames, no main hop.
 */
import {
  FrameKind,
  decodeCommandRequest,
  decodeFrame,
  encodeError,
  encodeFrame,
} from "@workspace/platform/wire";
import { loadAddon } from "./addon";

interface ParentMessage {
  type: "core-port" | "rpc" | "rpc-binary" | "trim" | "stats" | "set-stats";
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

// argv[2] is the addon path and argv[3] the host's userData dir. The addon
// mirrors the GPU preference into that directory for the next boot; it reads it
// from the environment, so publish it before `initApp()` runs.
const hostUserData = process.argv[3];
if (hostUserData) process.env.BASALT_USER_DATA_DIR = hostUserData;

const addon = loadAddon();
console.log(addon.initApp());

const parentPort = process.parentPort;

function reply(message: Record<string, unknown>): void {
  parentPort.postMessage(message);
}

async function serveFrame(port: CorePort, data: unknown): Promise<void> {
  const frame = decodeFrame(data as ArrayBuffer | ArrayBufferView);
  if (frame.kind !== FrameKind.Request) return;

  const command = decodeCommandRequest(frame.payload);
  try {
    const cached = addon.cachedBinary(command);
    const bytes = cached ?? (await addon.invokeBinary(command, {}));
    if (process.env.BASALT_DEBUG_IPC) {
      console.log(
        `[Core] port ${command} ${bytes.length}B ${cached ? "hit" : "miss"}`,
      );
    }
    port.postMessage(
      encodeFrame(
        FrameKind.Response,
        frame.requestId,
        frame.generation,
        bytes,
      ),
    );
  } catch (error) {
    port.postMessage(
      encodeError(frame.requestId, String(error), frame.generation),
    );
  }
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
        .then((result) => reply({ type: "rpc-result", id, ok: true, result }))
        .catch((error: unknown) =>
          reply({ type: "rpc-result", id, ok: false, error: String(error) }),
        );
      return;
    }
    case "rpc-binary": {
      const id = data.id;
      const command = data.command ?? "";
      const payload = data.payload ?? {};
      void (async () => {
        try {
          const cached = addon.cachedBinary(command);
          const bytes = cached ?? (await addon.invokeBinary(command, payload));
          reply({ type: "rpc-binary-result", id, ok: true, result: bytes });
        } catch (error) {
          reply({
            type: "rpc-binary-result",
            id,
            ok: false,
            error: String(error),
          });
        }
      })();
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

// Events are small and already coalesced upstream (100 ms debounce, 400 ms max
// batch); main forwards them to `webContents.send` unchanged.
addon.setEventEmitter((error, envelope) => {
  if (error) {
    console.error("[Core] event emitter error:", error);
    return;
  }
  parentPort.postMessage({
    type: "event",
    event: envelope.event,
    payload: envelope.payload,
  });
});

parentPort.postMessage({ type: "ready" });
