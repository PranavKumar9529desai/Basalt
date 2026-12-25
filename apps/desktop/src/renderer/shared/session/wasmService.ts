import {
  signal,
  type IDisposable,
  type ReadonlySignal,
} from "@workspace/utils/pure";

export type WasmRuntimeStatus = "idle" | "loading" | "ready" | "error";

export interface WasmRuntimeState {
  readonly status: WasmRuntimeStatus;
  readonly error: string | null;
}

export type WasmExportsLoader<TExports = unknown> = () => Promise<TExports>;
export type LinkRulesInstaller<TExports = unknown> = (exports: TExports) => void;

export interface WasmRuntimeServiceOptions<TExports = unknown> {
  readonly loader?: WasmExportsLoader<TExports>;
}

/**
 * Lazy app-lifetime WASM runtime service owned by `BasaltHost` (ADR-0149).
 * Tracks readiness/error signals, avoids latching failed loads so retries
 * recover cleanly, and re-runs registered link-rule installers on every
 * successful initialization.
 */
export class WasmRuntimeService<TExports = unknown> {
  private readonly stateSignal = signal<WasmRuntimeState>({
    status: "idle",
    error: null,
  });
  private readonly installers = new Set<LinkRulesInstaller<TExports>>();
  private loader: WasmExportsLoader<TExports> | null;
  private loadedExports: TExports | null = null;
  private inflight: Promise<TExports> | null = null;
  private disposed = false;

  readonly state: ReadonlySignal<WasmRuntimeState> = this.stateSignal;

  constructor(options: WasmRuntimeServiceOptions<TExports> = {}) {
    this.loader = options.loader ?? null;
  }

  get status(): WasmRuntimeStatus {
    return this.stateSignal.get().status;
  }

  get error(): string | null {
    return this.stateSignal.get().error;
  }

  get isReady(): boolean {
    return this.stateSignal.get().status === "ready";
  }

  get exports(): TExports | null {
    return this.loadedExports;
  }

  setLoader(loader: WasmExportsLoader<TExports>): void {
    this.loader = loader;
  }

  /**
   * Register a link-rule installer that receives the loaded WASM exports on
   * every successful init or recovery. Runs synchronously when already ready.
   */
  registerLinkRulesInstaller(
    installer: LinkRulesInstaller<TExports>,
  ): IDisposable {
    if (this.disposed) {
      return { dispose: () => {} };
    }
    this.installers.add(installer);
    if (this.loadedExports !== null && this.isReady) {
      this.invokeInstaller(installer, this.loadedExports);
    }
    return {
      dispose: () => {
        this.installers.delete(installer);
      },
    };
  }

  /**
   * Lazily load and initialize the WASM runtime (single-flight). Failures
   * transition to `"error"` without latching the promise so a subsequent call
   * or {@link retry} can recover cleanly.
   */
  async ensureLoaded(): Promise<TExports> {
    if (this.disposed) {
      throw new Error("WasmRuntimeService is disposed.");
    }
    if (this.isReady && this.loadedExports !== null) {
      return this.loadedExports;
    }
    if (this.inflight) {
      return this.inflight;
    }
    if (!this.loader) {
      const err = new Error("No WASM loader configured on WasmRuntimeService.");
      this.stateSignal.set({ status: "error", error: err.message });
      throw err;
    }

    this.stateSignal.set({ status: "loading", error: null });
    const run = this.loader()
      .then((exports) => {
        if (this.disposed) {
          throw new Error("WasmRuntimeService was disposed during load.");
        }
        this.loadedExports = exports;
        this.inflight = null;
        this.stateSignal.set({ status: "ready", error: null });
        for (const installer of Array.from(this.installers)) {
          this.invokeInstaller(installer, exports);
        }
        return exports;
      })
      .catch((err: unknown) => {
        this.loadedExports = null;
        this.inflight = null;
        if (!this.disposed) {
          const message = err instanceof Error ? err.message : String(err);
          this.stateSignal.set({ status: "error", error: message });
        }
        throw err;
      });
    this.inflight = run;
    return run;
  }

  /** Drop any error/instance state and re-run the lazy loader. */
  async retry(): Promise<TExports> {
    this.loadedExports = null;
    this.inflight = null;
    if (!this.disposed) {
      this.stateSignal.set({ status: "idle", error: null });
    }
    return this.ensureLoaded();
  }

  /** Reset loaded exports and readiness state (e.g. after a WASM trap). */
  reset(): void {
    this.loadedExports = null;
    this.inflight = null;
    this.stateSignal.set({ status: "idle", error: null });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.installers.clear();
    this.loadedExports = null;
    this.inflight = null;
    this.stateSignal.set({ status: "idle", error: null });
  }

  private invokeInstaller(
    installer: LinkRulesInstaller<TExports>,
    exports: TExports,
  ): void {
    try {
      installer(exports);
    } catch (err) {
      console.error("[WasmRuntimeService] link rules installer failed:", err);
    }
  }
}

export function createWasmRuntimeService<TExports = unknown>(
  options?: WasmRuntimeServiceOptions<TExports>,
): WasmRuntimeService<TExports> {
  return new WasmRuntimeService(options);
}
