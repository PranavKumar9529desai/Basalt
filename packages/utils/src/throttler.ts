export interface IDisposable {
  dispose(): void;
}

/**
 * Throttler collapses multiple asynchronous tasks into at most one active execution
 * and at most one pending execution.
 * Adapted from VS Code's `vs/base/common/async.ts`.
 *
 * Guarantees:
 * - If idle, `queue(task)` executes immediately.
 * - If active, `queue(task)` replaces any previously queued task, ensuring only the
 *   freshest requested state runs next.
 * - Superseded tasks are rejected with a `"Superseded by newer task"` error.
 * - Bounded concurrency: disk/network I/O never stacks up into an unbounded promise chain.
 */
export class Throttler implements IDisposable {
  private _activePromise: Promise<unknown> | null = null;
  private _queuedFactory: (() => Promise<unknown>) | null = null;
  private _isDisposed = false;

  get isBusy(): boolean {
    return this._activePromise !== null;
  }

  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Queue an asynchronous task. If an execution is currently running, this task will
   * execute immediately after it completes, dropping any previously queued task.
   */
  queue<T>(taskFactory: () => Promise<T>): Promise<T> {
    if (this._isDisposed) {
      return Promise.reject(new Error("Throttler is disposed"));
    }

    if (this._activePromise) {
      this._queuedFactory = taskFactory;
      return this._activePromise.then(() => {
        if (this._queuedFactory === taskFactory) {
          this._queuedFactory = null;
          return this.queue(taskFactory);
        }
        return Promise.reject(new Error("Superseded by newer task"));
      });
    }

    const promise = taskFactory().finally(() => {
      this._activePromise = null;
    });

    this._activePromise = promise;
    return promise;
  }

  dispose(): void {
    this._isDisposed = true;
    this._queuedFactory = null;
  }
}
