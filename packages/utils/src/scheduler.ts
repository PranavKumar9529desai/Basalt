import { useEffect, useState } from "react";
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
 * - Cross-environment timer handle abstraction (works identically in the renderer, Node, and Vitest).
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

/**
 * Sequencing guard for async query channels: each run allocates the next
 * ticket, and only the newest ticket may commit its result. Superseded
 * in-flight runs are dropped on arrival instead of overwriting fresher
 * data (the classic as-you-type flicker).
 */
export interface SeqGuard {
  /** Allocate the next ticket; pair with `isCurrent`. */
  next: () => number;
  /** True when `ticket` is the newest allocation. */
  isCurrent: (ticket: number) => boolean;
  /** Drop every in-flight run by advancing past their tickets. */
  invalidate: () => void;
}

export function createSeqGuard(): SeqGuard {
  let latest = 0;
  return {
    next: () => ++latest,
    isCurrent: (ticket) => ticket === latest,
    invalidate: () => {
      latest += 1;
    },
  };
}

/** Trailing-edge debouncer over `RunOnceScheduler`. */
export interface Debouncer {
  /** (Re)arm the trailing run after the configured delay. */
  schedule: () => void;
  /** Cancel a pending run without disposing. */
  cancel: () => void;
  /** Cancel a pending run and release the scheduler. */
  dispose: () => void;
}

export function createDebouncer(run: () => void, delayMs: number): Debouncer {
  const scheduler = new RunOnceScheduler(run, delayMs);
  return {
    schedule: () => scheduler.schedule(),
    cancel: () => scheduler.cancel(),
    dispose: () => scheduler.dispose(),
  };
}

/** Trailing-edge debounced mirror of `value` (search-input pattern). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const debouncer = createDebouncer(() => setDebounced(value), delayMs);
    debouncer.schedule();
    return () => debouncer.dispose();
  }, [value, delayMs]);
  return debounced;
}
