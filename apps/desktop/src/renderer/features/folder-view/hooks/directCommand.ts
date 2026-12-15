import {
  bridgeHostAdapter,
  createDirectTransport,
  type CodedTransportError,
  type DirectPortLike,
  type DirectTransport,
  type SendOptions,
} from "@workspace/platform";
import { DisposableStore } from "@workspace/utils";

/**
 * Direct-port command binding for folder-view hooks (ADR-0140 decision 9):
 * Rust commands travel the renderer↔core port, host commands the preload
 * bridge. One transport is shared process-wide through the global registry,
 * so sibling feature bindings attach to the same port instead of a second.
 */
export class DirectCommandError extends Error {
  readonly code: string;
  readonly endpoint: string;

  constructor(error: CodedTransportError) {
    super(`${error.code} (${error.endpoint}): ${error.message}`);
    this.name = "DirectCommandError";
    this.code = error.code;
    this.endpoint = error.endpoint;
  }
}

class PortAdapter implements DirectPortLike {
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
      new Error(`[directCommand] host bridge unavailable for '${cmd}'`),
    );
  }
  return bridge.invoke<T>(cmd, args);
}

interface DirectCommandRegistry {
  transport: DirectTransport;
  disposables: DisposableStore;
  attachedPort: unknown;
  listening: boolean;
}

const REGISTRY_KEY = Symbol.for("basalt.directCommandRegistry");

function registry(): DirectCommandRegistry {
  const host = globalThis as unknown as Record<
    symbol,
    DirectCommandRegistry | undefined
  >;
  let state = host[REGISTRY_KEY];
  if (!state) {
    state = {
      transport: createDirectTransport({
        host: bridgeHostAdapter(invokeHost),
      }),
      disposables: new DisposableStore(),
      attachedPort: null,
      listening: false,
    };
    host[REGISTRY_KEY] = state;
  }
  return state;
}

export function attachDirectPort(port: DirectPortLike): void {
  const state = registry();
  if (state.attachedPort === port) return;
  state.attachedPort = port;
  state.transport.attachPort(port);
}

function attachWindowPort(port: MessagePort): void {
  const state = registry();
  if (state.attachedPort === port) return;
  state.attachedPort = port;
  state.transport.attachPort(new PortAdapter(port));
}

function listenForCorePort(state: DirectCommandRegistry): void {
  if (state.listening || typeof window === "undefined") return;
  state.listening = true;
  state.disposables.addEventListener(
    window,
    "message",
    (event: MessageEvent) => {
      if (event.source !== window || event.data !== "basalt:core-port") return;
      const port = event.ports?.[0];
      if (port) attachWindowPort(port);
    },
  );
  window.postMessage("basalt:core-ready", "*");
}

listenForCorePort(registry());

export async function sendDirectCommand<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
  options?: SendOptions,
): Promise<T> {
  const state = registry();
  listenForCorePort(state);
  const outcome = await state.transport.send<T>(command, args, options);
  if (!outcome.ok) throw new DirectCommandError(outcome.error);
  return outcome.value;
}
