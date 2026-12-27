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
      getPathForFile?: (file: File) => string;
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
