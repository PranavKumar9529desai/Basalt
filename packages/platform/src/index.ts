/**
 * @workspace/platform
 * Unified platform transport seam between UI and native desktop host (Electron vs Tauri).
 */

export type UnlistenFn = () => void;

export interface PlatformBridge {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  listen<T = unknown>(event: string, handler: (payload: T) => void): Promise<UnlistenFn>;
  readonly runtime: "electron" | "tauri" | "web";
}

declare global {
  interface Window {
    basalt?: {
      invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
      listen<T = unknown>(event: string, handler: (payload: T) => void): Promise<() => void>;
      platform?: string;
    };
    __TAURI_INTERNALS__?: unknown;
  }
}

class ElectronPlatformAdapter implements PlatformBridge {
  readonly runtime = "electron" as const;

  async invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    if (!window.basalt) {
      throw new Error(`[Platform] Electron bridge 'window.basalt' not available for '${cmd}'`);
    }
    return window.basalt.invoke<T>(cmd, args);
  }

  async listen<T = unknown>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    if (!window.basalt) {
      throw new Error(`[Platform] Electron bridge 'window.basalt' not available for '${event}'`);
    }
    return window.basalt.listen<T>(event, handler);
  }
}

class TauriPlatformAdapter implements PlatformBridge {
  readonly runtime = "tauri" as const;

  // Platform exception: @tauri-apps/api modules are dynamically imported on demand
  // only when running within a Tauri host to avoid bundling or runtime errors in Electron.
  async invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T>(cmd, args);
  }

  async listen<T = unknown>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    const { listen } = await import("@tauri-apps/api/event");
    return listen<T>(event, (e) => handler(e.payload));
  }
}

class WebFallbackAdapter implements PlatformBridge {
  readonly runtime = "web" as const;

  async invoke<T = unknown>(cmd: string): Promise<T> {
    console.warn(`[Platform:WebFallback] invoke("${cmd}") called without native host.`);
    return null as unknown as T;
  }

  async listen(_event: string): Promise<UnlistenFn> {
    console.warn(`[Platform:WebFallback] listen("${_event}") called without native host.`);
    return () => {};
  }
}

let activePlatform: PlatformBridge | null = null;

export function getPlatform(): PlatformBridge {
  if (activePlatform) return activePlatform;

  if (typeof window !== "undefined" && window.basalt) {
    activePlatform = new ElectronPlatformAdapter();
  } else if (typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)) {
    activePlatform = new TauriPlatformAdapter();
  } else {
    activePlatform = new WebFallbackAdapter();
  }

  return activePlatform;
}

export const platform = {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => getPlatform().invoke<T>(cmd, args),
  listen: <T = unknown>(event: string, handler: (payload: T) => void) => getPlatform().listen<T>(event, handler),
  get runtime() {
    return getPlatform().runtime;
  },
};
