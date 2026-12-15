/**
 * The one process-wide direct transport (ADR-0140 decisions 9–11, #508):
 * every renderer caller — hub clients, generated endpoint tables, feature
 * hooks — sends through this singleton instead of binding its own port.
 *
 * Rust commands travel the transferred core `MessagePort`; host commands
 * travel the preload bridge (`window.basalt.invoke`). The singleton owns
 * the single `basalt:core-port` window listener: it attaches before
 * posting `basalt:core-ready`, ignores re-delivery of the same port, and
 * queues port-bound sends until the first port arrives (boot callers race
 * the transfer otherwise). A replacement port (core restart) re-attaches
 * through the transport, settling in-flight work as `core_restarted`.
 */
import {
  bridgeHostAdapter,
  createDirectTransport,
  expectSuccess,
  type DirectPortLike,
  type DirectTransport,
  type SendOptions,
} from "./directTransport";

const PORT_MESSAGE = "basalt:core-port";
const READY_MESSAGE = "basalt:core-ready";

/** `DirectPortLike` over a transferred `MessagePort` (listener-slot free). */
class MessagePortAdapter implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  private listening = false;
  private readonly onPortMessage = (event: MessageEvent): void => {
    this.onmessage?.({ data: event.data });
  };
  private readonly onPortClose = (): void => {
    this.onclose?.(undefined);
  };

  constructor(private readonly port: MessagePort) {}

  postMessage(data: Uint8Array): void {
    this.port.postMessage(data);
  }

  start(): void {
    if (this.listening) return;
    this.listening = true;
    this.port.addEventListener("message", this.onPortMessage);
    this.port.addEventListener("close", this.onPortClose);
    this.port.start();
  }
}

function invokeHost<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const bridge = typeof window !== "undefined" ? window.basalt : undefined;
  if (!bridge) {
    return Promise.reject(
      new Error(`[platform transport] host bridge unavailable for '${cmd}'`),
    );
  }
  return bridge.invoke<T>(cmd, args);
}

let transport: DirectTransport | null = null;
let listening = false;
let attachedRawPort: unknown = null;
let attachedPortLike: DirectPortLike | null = null;

function onWindowMessage(event: MessageEvent): void {
  if (event.source !== window || event.data !== PORT_MESSAGE) return;
  const port = event.ports?.[0];
  if (port) attachRawPort(port);
}

function attachRawPort(port: MessagePort): void {
  if (attachedRawPort === port) return;
  attachedRawPort = port;
  attachedPortLike = null;
  getDirectTransport().attachPort(new MessagePortAdapter(port));
}

/**
 * Attach a `DirectPortLike` to the singleton (tests drive loopback ports
 * through the real frame codec). Re-attaching the same port is a no-op;
 * a fresh port replaces the old one, settling in-flight work.
 */
export function attachDirectTransportPort(port: DirectPortLike): void {
  if (attachedPortLike === port) return;
  attachedPortLike = port;
  attachedRawPort = null;
  getDirectTransport().attachPort(port);
}

/** The process-wide direct transport, created lazily on first use. */
export function getDirectTransport(): DirectTransport {
  if (transport) return transport;
  const queueUntilPort =
    typeof window !== "undefined" && Boolean(window.basalt);
  transport = createDirectTransport({
    host: bridgeHostAdapter(invokeHost),
    queueUntilPort,
  });
  if (typeof window !== "undefined" && !listening) {
    listening = true;
    window.addEventListener("message", onWindowMessage);
    window.postMessage(READY_MESSAGE, "*");
  }
  return transport;
}

/**
 * Send one command through the singleton and unwrap its coded outcome,
 * throwing `TransportCallError` (carrying the wire code) on failure.
 */
export async function sendDirectCommand<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
  options?: SendOptions,
): Promise<T> {
  const outcome = await getDirectTransport().send<T>(command, args, options);
  return expectSuccess(outcome);
}
