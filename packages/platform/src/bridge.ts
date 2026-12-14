import { coreBulk } from "./corePort";
import type { BulkEndpoint } from "./generated/core-contract";
import { hasIpcTimingListener, emitIpcTiming } from "./ipcTiming";

export interface PlatformBridge {
  readonly runtime: "electron" | "web";
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  listen<T = unknown>(
    event: string,
    handler: (payload: T) => void,
  ): Promise<UnlistenFn>;
}

export type UnlistenFn = () => void;

declare global {
  interface Window {
    basalt?: {
      invoke<T = unknown>(
        cmd: string,
        args?: Record<string, unknown>,
      ): Promise<T>;
      listen<T = unknown>(
        event: string,
        handler: (payload: unknown) => void,
      ): () => void;
      platform?: string;
      isWordMisspelled?: (word: string) => boolean;
      getWordSuggestions?: (word: string) => string[];
      setZoomFactor?: (factor: number) => void;
      getZoomFactor?: () => number;
    };
  }
}

class ElectronBridge implements PlatformBridge {
  readonly runtime = "electron" as const;

  async invoke<T = unknown>(
    cmd: string,
    args?: Record<string, unknown>,
  ): Promise<T> {
    const bridge = window.basalt;
    if (!bridge)
      throw new Error(`[Platform] host bridge unavailable for '${cmd}'`);
    return bridge.invoke<T>(cmd, args);
  }

  async listen<T = unknown>(
    event: string,
    handler: (payload: T) => void,
  ): Promise<UnlistenFn> {
    const bridge = window.basalt;
    if (!bridge)
      throw new Error(`[Platform] host bridge unavailable for '${event}'`);
    return bridge.listen(event, handler as (payload: unknown) => void);
  }
}

class WebBridge implements PlatformBridge {
  readonly runtime = "web" as const;

  async invoke<T = unknown>(cmd: string): Promise<T> {
    throw new Error(`[Platform] no host bridge; cannot invoke '${cmd}'`);
  }

  async listen<T = unknown>(
    _event: string,
    _handler: (payload: T) => void,
  ): Promise<UnlistenFn> {
    return () => {};
  }
}

const bridge: PlatformBridge =
  typeof window !== "undefined" && window.basalt
    ? new ElectronBridge()
    : new WebBridge();

export function getPlatformBridge(): PlatformBridge {
  return bridge;
}

export interface SendTransport {
  readonly runtime: "electron" | "web";
  hostRequest(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<unknown>;
  bulkRequest(
    endpoint: BulkEndpoint,
    generation: number,
    args?: Record<string, unknown>,
  ): Promise<Uint8Array>;
}

function electronTransport(): SendTransport {
  return {
    runtime: "electron",
    hostRequest: async (endpoint, args) => {
      const dispatchMs = hasIpcTimingListener() ? performance.now() : 0;
      const result = await bridge.invoke(endpoint, args);
      if (dispatchMs > 0) emitIpcTiming(endpoint, dispatchMs);
      return result;
    },
    bulkRequest: (endpoint, generation, args) =>
      coreBulk(endpoint, generation, args),
  };
}

function webTransport(): SendTransport {
  return {
    runtime: "web",
    hostRequest: async (endpoint) => {
      throw new Error(`[Platform] no host bridge; cannot send '${endpoint}'`);
    },
    bulkRequest: async (endpoint) => {
      throw new Error(`[Platform] no core port; cannot send '${endpoint}'`);
    },
  };
}

const sendTransport: SendTransport =
  bridge.runtime === "electron" ? electronTransport() : webTransport();

export function getSendTransport(): SendTransport {
  return sendTransport;
}
