import type { IDisposable } from "./disposable";

export type TimeoutHandle = ReturnType<typeof setTimeout>;

/**
 * A debounced single-execution scheduler adapted from VS Code (`vs/base/common/async.ts`).
 *
 * Replaces repetitive `let timer: TimeoutHandle; clearTimeout(timer); timer = setTimeout(...)`
 * boilerplate across controllers and views.
 *
 * Features:
 * - Implements `IDisposable` so it plugs directly into `DisposableStore` and `useDisposables()`.
 * - Cross-environment timer handle abstraction (works identically in WebKit/CEF webviews, Node, and Vitest).
 * - Safe against re-entrancy and post-unmount execution.
 */
export class RunOnceScheduler implements IDisposable {
  private _timer: TimeoutHandle | undefined;
  private _isDisposed = false;

  constructor(
    private readonly _runner: () => void,
    private readonly _defaultDelayMs: number,
  ) {}

  /**
   * True if a delayed execution is currently scheduled.
   */
  get isScheduled(): boolean {
    return this._timer !== undefined;
  }

  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Schedule the runner to execute after `delay` milliseconds (defaults to the constructor delay).
   * If an execution is already scheduled, it is rescheduled (trailing-edge debouncing).
   */
  schedule(delay: number = this._defaultDelayMs): void {
    if (this._isDisposed) return;

    this.cancel();

    this._timer = setTimeout(() => {
      this._timer = undefined;
      if (!this._isDisposed) {
        this._runner();
      }
    }, Math.max(0, delay));
  }

  /**
   * Cancels any pending scheduled execution without disposing the scheduler.
   */
  cancel(): void {
    if (this._timer !== undefined) {
      clearTimeout(this._timer);
      this._timer = undefined;
    }
  }

  /**
   * Cancels any pending execution and permanently disposes the scheduler.
   */
  dispose(): void {
    this._isDisposed = true;
    this.cancel();
  }
}
