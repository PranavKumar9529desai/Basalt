import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunOnceScheduler } from "./scheduler";

describe("RunOnceScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("executes callback after delay", () => {
    const fn = vi.fn();
    const scheduler = new RunOnceScheduler(fn, 100);

    expect(scheduler.isScheduled).toBe(false);
    scheduler.schedule();
    expect(scheduler.isScheduled).toBe(true);

    vi.advanceTimersByTime(50);
    expect(fn).not.toHaveBeenCalled();
    expect(scheduler.isScheduled).toBe(true);

    vi.advanceTimersByTime(50);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(scheduler.isScheduled).toBe(false);
  });

  it("reschedules and debounces trailing edge on repeated calls", () => {
    const fn = vi.fn();
    const scheduler = new RunOnceScheduler(fn, 100);

    scheduler.schedule();
    vi.advanceTimersByTime(60);

    // Call schedule again before previous timer expires
    scheduler.schedule();
    vi.advanceTimersByTime(60);
    expect(fn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(40);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("allows custom delay override", () => {
    const fn = vi.fn();
    const scheduler = new RunOnceScheduler(fn, 500);

    scheduler.schedule(50);
    vi.advanceTimersByTime(50);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("cancels pending execution", () => {
    const fn = vi.fn();
    const scheduler = new RunOnceScheduler(fn, 100);

    scheduler.schedule();
    expect(scheduler.isScheduled).toBe(true);

    scheduler.cancel();
    expect(scheduler.isScheduled).toBe(false);

    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();
  });

  it("disposes and ignores subsequent schedule requests", () => {
    const fn = vi.fn();
    const scheduler = new RunOnceScheduler(fn, 100);

    scheduler.schedule();
    scheduler.dispose();

    expect(scheduler.isDisposed).toBe(true);
    expect(scheduler.isScheduled).toBe(false);

    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();

    // Scheduling after dispose is a safe no-op
    scheduler.schedule();
    expect(scheduler.isScheduled).toBe(false);
  });

  it("handles runner rescheduling itself safely", () => {
    let runs = 0;
    let scheduler!: RunOnceScheduler;
    scheduler = new RunOnceScheduler(() => {
      runs++;
      if (runs < 3) {
        scheduler.schedule(50);
      }
    }, 50);

    scheduler.schedule();
    vi.advanceTimersByTime(50);
    expect(runs).toBe(1);

    vi.advanceTimersByTime(50);
    expect(runs).toBe(2);

    vi.advanceTimersByTime(50);
    expect(runs).toBe(3);

    vi.advanceTimersByTime(50);
    expect(runs).toBe(3); // stopped
  });
});
