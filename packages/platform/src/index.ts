/**
 * @workspace/platform
 * Abstract platform transport seam between UI and native desktop host (Electron vs Tauri).
 * Strictly decoupled from any desktop framework SDK (CONVENTIONS.md §2.5).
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
    __TAURI_INTERNALS__?: {
      invoke?: <T>(cmd: string, args?: unknown) => Promise<T>;
      transformCallback?: (callback: (payload: unknown) => void) => number;
      unregisterCallback?: (id: number) => void;
    };
    __TAURI__?: {
      core?: {
        invoke?: <T>(cmd: string, args?: unknown) => Promise<T>;
      };
    };
  }
}

class ElectronBridgeAdapter implements PlatformBridge {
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
class TauriInternalsAdapter implements PlatformBridge {
  readonly runtime = "tauri" as const;

  async invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const invokeFn = window.__TAURI_INTERNALS__?.invoke ?? window.__TAURI__?.core?.invoke;
    if (invokeFn) {
      return invokeFn<T>(cmd, args);
    }
    throw new Error(`[Platform:Tauri] Tauri invoke unavailable for '${cmd}'`);
  }

  async listen<T = unknown>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    const internals = window.__TAURI_INTERNALS__;
    if (internals?.invoke && internals.transformCallback) {
      const id = internals.transformCallback((payload) => handler(payload as T));
      void internals.invoke('plugin:event|listen', { event, handler: id });
      return () => {
        if (id && internals.unregisterCallback) {
          internals.unregisterCallback(id);
        }
      };
    }
    return () => {};
  }
}

class FallbackBridgeAdapter implements PlatformBridge {
  readonly runtime = "web" as const;

  async invoke<T = unknown>(cmd: string): Promise<T> {
    console.warn(`[Platform:Fallback] invoke("${cmd}") called without active desktop bridge.`);
    return null as unknown as T;
  }

  async listen(_event: string): Promise<UnlistenFn> {
    console.warn(`[Platform:Fallback] listen("${_event}") called without active desktop bridge.`);
    return () => {};
  }
}

let activeBridge: PlatformBridge | null = null;

export function setPlatformBridge(bridge: PlatformBridge): void {
  activeBridge = bridge;
}

export function getPlatform(): PlatformBridge {
  if (activeBridge) return activeBridge;

  // Auto-detect Electron environment via window.basalt
  if (typeof window !== "undefined" && window.basalt) {
    activeBridge = new ElectronBridgeAdapter();
    return activeBridge;
  }

  // Auto-detect Tauri environment via __TAURI_INTERNALS__ or __TAURI__
  if (typeof window !== "undefined" && (window.__TAURI_INTERNALS__ || window.__TAURI__)) {
    activeBridge = new TauriInternalsAdapter();
    return activeBridge;
  }

  return new FallbackBridgeAdapter();
}

export const platform = {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => getPlatform().invoke<T>(cmd, args),
  listen: <T = unknown>(event: string, handler: (payload: T) => void) => getPlatform().listen<T>(event, handler),
  get runtime() {
    return getPlatform().runtime;
  },
};
