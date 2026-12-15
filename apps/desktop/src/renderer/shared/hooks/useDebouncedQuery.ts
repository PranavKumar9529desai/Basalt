import { RunOnceScheduler } from "@workspace/utils";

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

/** Trailing-edge debouncer over the canonical `RunOnceScheduler`. */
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
