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
  DIRECT_FRAME_HEADER_BYTES,
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { loadAddon } from "./addon";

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

// argv[2] is the addon path and argv[3] the host's userData dir. The addon
// mirrors the GPU preference into that directory for the next boot; it reads it
// from the environment, so publish it before `initApp()` runs.
const hostUserData = process.argv[3];
if (hostUserData) process.env.BASALT_USER_DATA_DIR = hostUserData;

const addon = loadAddon();
console.log(addon.initApp());

/** Direct-transport surface: coded JSON routes + raw-byte attachments. */
const directSurface: DirectCoreSurface = {
  invokeCoded: (command, args) => addon.invokeCoded(command, args),
  invokeBinary: (command, args) => addon.invokeBinary(command, args),
  invokeBytesCoded: (command, args, bytes) =>
    addon.invokeBytesCoded(command, args, Buffer.from(bytes)),
  cachedBinary: (command) => addon.cachedBinary(command),
};

const DIRECT_BINARY_COMMANDS: ReadonlySet<string> = new Set([
  "get_vault_tree",
  "graph_session_open",
  "graph_session_step",
]);

const parentPort = process.parentPort;

function reply(message: Record<string, unknown>): void {
  parentPort.postMessage(message);
}

function announceActiveVaultFromResult(result: unknown): void {
  if (typeof result !== "object" || result === null || !("vault_path" in result)) {
    return;
  }
  const path = (result as { vault_path?: unknown }).vault_path;
  reply({
    type: "active-vault",
    path: typeof path === "string" ? path : null,
  });
}

// Frames post as structured clones. Electron's `MessagePortMain` transfer list
// only accepts other ports (`ParentPort` has no transfer argument at all), and
// its deserializer rejects transferred buffers, so listing one would throw and
// drop the response. The platform's single copy is the floor here.
async function serveFrame(port: CorePort, data: unknown): Promise<void> {
  // Dispatch lives in answerDirectRequest: v4 direct frames, with a coded
  // error reply for anything undecodable (a coded reply, no silent drop).
  const frame = await answerDirectRequest(
    data as ArrayBuffer | ArrayBufferView,
    {
      ...directSurface,
      async invokeCoded(command, args) {
        const result = await directSurface.invokeCoded(command, args);
        announceActiveVaultFromResult(
          typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === true
            ? (result as { value?: unknown }).value
            : result,
        );
        return result;
      },
    },
    { binaryCommands: DIRECT_BINARY_COMMANDS },
  );
  if (process.env.BASALT_DEBUG_IPC) {
    const bytes = frame.length - DIRECT_FRAME_HEADER_BYTES;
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
          announceActiveVaultFromResult(result);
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
