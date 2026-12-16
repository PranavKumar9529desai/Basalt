/**
 * The one browser transport factory (ADR-0140 decisions 9–11, #510):
 * entry code creates a single instance and threads it into the hub
 * (`createApp({ directTransport })`); no module-global accessor exists.
 *
 * Rust commands travel the transferred core `MessagePort`; host commands
 * travel the preload bridge (`window.basalt.invoke`). The instance owns
 * its `basalt:core-port` window listener: it attaches before posting
 * `basalt:core-ready`, ignores re-delivery of the same port, and queues
 * port-bound sends until the first port arrives (boot callers race the
 * transfer otherwise). A replacement port (core restart) re-attaches
 * through the transport, settling in-flight work as `core_restarted`.
 */
import {
  bridgeHostAdapter,
  createDirectTransport,
  type DirectPortLike,
  type DirectTransport,
  type HostAdapterLike,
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

export interface BrowserTransportDeps {
  /** Host adapter override (tests); defaults to the preload bridge. */
  readonly host?: HostAdapterLike;
  /** Queue port-bound sends until the first port attaches (default: on
   *  when the preload bridge is present, matching the boot race). */
  readonly queueUntilPort?: boolean;
}

/**
 * Create the browser transport for this window. Port-handshake state
 * lives in this instance's closure; creating a second instance starts
 * a second handshake, so entry code creates exactly one.
 */
export function createBrowserTransport(
  deps: BrowserTransportDeps = {},
): DirectTransport {
  const queueUntilPort =
    deps.queueUntilPort ??
    (typeof window !== "undefined" && Boolean(window.basalt));
  const transport = createDirectTransport({
    host: deps.host ?? bridgeHostAdapter(invokeHost),
    queueUntilPort,
  });

  let attachedRawPort: unknown = null;

  function attachRawPort(port: MessagePort): void {
    if (attachedRawPort === port) return;
    attachedRawPort = port;
    transport.attachPort(new MessagePortAdapter(port));
  }

  function onWindowMessage(event: MessageEvent): void {
    if (event.source !== window || event.data !== PORT_MESSAGE) return;
    const port = event.ports?.[0];
    if (port) attachRawPort(port);
  }

  if (typeof window !== "undefined") {
    window.addEventListener("message", onWindowMessage);
    window.postMessage(READY_MESSAGE, "*");
  }
  return transport;
}
