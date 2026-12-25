/**
 * HostDevBridge — single host-owned gate for dev/bench/agent globals
 * (ADR-0149). When disabled (production builds without `__VITE_BENCH__`),
 * every write is a no-op and every read returns `undefined`.
 */
export interface HostDevBridgeOptions {
  readonly enabled?: boolean;
  readonly target?: Record<string, unknown> | null;
}

export const DEV_GLOBAL_KEYS = {
  appRuntime: "__basaltAppRuntime",
  agent: "__basaltAgent",
  lastPaste: "__basaltLastPaste",
  reactProbe: "__basaltReactProbe",
  commitCount: "__basaltCommitCount",
  hookTap: "__basaltHookTap",
  probe: "__basaltProbe",
} as const;

function defaultEnabled(): boolean {
  return Boolean(
    import.meta.env.DEV ||
      (typeof __VITE_BENCH__ !== "undefined" && __VITE_BENCH__),
  );
}

function defaultTarget(): Record<string, unknown> | null {
  return typeof window !== "undefined"
    ? (window as unknown as Record<string, unknown>)
    : null;
}

export class HostDevBridge {
  readonly enabled: boolean;
  private readonly target: Record<string, unknown> | null;
  private readonly ownedKeys = new Set<string>();
  private disposed = false;

  constructor(options: HostDevBridgeOptions = {}) {
    this.enabled = options.enabled ?? defaultEnabled();
    this.target =
      options.target !== undefined ? options.target : defaultTarget();
  }

  setGlobal<T>(key: string, value: T): boolean {
    if (!this.enabled || this.disposed || !this.target) return false;
    this.target[key] = value;
    this.ownedKeys.add(key);
    return true;
  }

  getGlobal<T = unknown>(key: string): T | undefined {
    if (!this.enabled || !this.target) return undefined;
    return this.target[key] as T | undefined;
  }

  deleteGlobal(key: string): void {
    if (!this.target) return;
    if (key in this.target) {
      delete this.target[key];
    }
    this.ownedKeys.delete(key);
  }

  setAppRuntime(runtime: unknown): boolean {
    return this.setGlobal(DEV_GLOBAL_KEYS.appRuntime, runtime);
  }

  clearAppRuntime(runtime?: unknown): void {
    if (!this.target) return;
    if (
      runtime === undefined ||
      this.target[DEV_GLOBAL_KEYS.appRuntime] === runtime
    ) {
      this.deleteGlobal(DEV_GLOBAL_KEYS.appRuntime);
    }
  }

  setAgentRegistry(registry: unknown): boolean {
    return this.setGlobal(DEV_GLOBAL_KEYS.agent, registry);
  }

  clearAgentRegistry(registry?: unknown): void {
    if (!this.target) return;
    if (
      registry === undefined ||
      this.target[DEV_GLOBAL_KEYS.agent] === registry
    ) {
      this.deleteGlobal(DEV_GLOBAL_KEYS.agent);
    }
  }

  setLastPaste(payload: unknown): boolean {
    return this.setGlobal(DEV_GLOBAL_KEYS.lastPaste, payload);
  }

  getReactProbe<T = unknown>(): T | undefined {
    return this.getGlobal<T>(DEV_GLOBAL_KEYS.reactProbe);
  }

  setReactProbe(probe: unknown): boolean {
    return this.setGlobal(DEV_GLOBAL_KEYS.reactProbe, probe);
  }

  getCommitCount(): number {
    const count = this.getGlobal<unknown>(DEV_GLOBAL_KEYS.commitCount);
    return typeof count === "number" ? count : 0;
  }

  setHookTap(tap: unknown): boolean {
    return this.setGlobal(DEV_GLOBAL_KEYS.hookTap, tap);
  }

  getProbe<T = unknown>(): T | undefined {
    return this.getGlobal<T>(DEV_GLOBAL_KEYS.probe);
  }

  setProbe(probe: unknown): boolean {
    return this.setGlobal(DEV_GLOBAL_KEYS.probe, probe);
  }

  clearProbe(probe?: unknown): void {
    if (!this.target) return;
    if (probe === undefined || this.target[DEV_GLOBAL_KEYS.probe] === probe) {
      this.deleteGlobal(DEV_GLOBAL_KEYS.probe);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const key of Array.from(this.ownedKeys)) {
      if (this.target && key in this.target) {
        delete this.target[key];
      }
    }
    this.ownedKeys.clear();
  }
}

export function createHostDevBridge(
  options?: HostDevBridgeOptions,
): HostDevBridge {
  return new HostDevBridge(options);
}
