export interface IDisposable {
  dispose(): void;
}

/**
 * A cooperative cancellation token passed into asynchronous pipelines.
 * Standardizes cancellation across file reads, search queries, and long-running jobs.
 *
 * Interoperates directly with web-standard AbortSignal (`fetch`, `workers`).
 */
export interface CancellationToken {
  /** True if cancellation has been requested. */
  readonly isCancellationRequested: boolean;
  /** The underlying web-standard AbortSignal. */
  readonly signal: AbortSignal;
  /** Register a callback invoked when cancellation is requested. */
  onCancellationRequested(listener: () => void): IDisposable;
}

/**
 * Manages the lifecycle of a CancellationToken.
 * Call `.cancel()` to request cancellation across all consumers of `.token`.
 */
export class CancellationTokenSource implements IDisposable {
  private readonly _controller = new AbortController();

  /**
   * The token passed to asynchronous workers and fetchers.
   */
  get token(): CancellationToken {
    const signal = this._controller.signal;
    return {
      get isCancellationRequested() {
        return signal.aborted;
      },
      signal,
      onCancellationRequested: (listener: () => void): IDisposable => {
        if (signal.aborted) {
          try {
            listener();
          } catch (err) {
            console.error("[CancellationToken] Uncaught listener error:", err);
          }
          return { dispose: () => {} };
        }

        const handleAbort = () => {
          try {
            listener();
          } catch (err) {
            console.error("[CancellationToken] Uncaught listener error:", err);
          }
        };

        signal.addEventListener("abort", handleAbort, { once: true });
        return {
          dispose: () => {
            signal.removeEventListener("abort", handleAbort);
          },
        };
      },
    };
  }

  /**
   * Cancels the token, triggering all registered cancellation listeners and aborting the signal.
   */
  cancel(): void {
    if (!this._controller.signal.aborted) {
      this._controller.abort();
    }
  }

  /**
   * Disposes the token source by requesting cancellation.
   */
  dispose(): void {
    this.cancel();
  }
}
