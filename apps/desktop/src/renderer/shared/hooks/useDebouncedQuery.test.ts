import { afterEach, describe, expect, it, vi } from "vitest";
import { createDebouncer, createSeqGuard } from "./useDebouncedQuery";

describe("createSeqGuard", () => {
  it("only the newest ticket is current", () => {
    const guard = createSeqGuard();
    const first = guard.next();
    const second = guard.next();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("invalidate drops in-flight runs and later tickets still commit", () => {
    const guard = createSeqGuard();
    const stale = guard.next();
    guard.invalidate();
    expect(guard.isCurrent(stale)).toBe(false);
    const fresh = guard.next();
    expect(guard.isCurrent(fresh)).toBe(true);
  });
});

describe("createDebouncer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces repeated schedules into one trailing run", () => {
    vi.useFakeTimers();
    const runs: string[] = [];
    const debouncer = createDebouncer(() => runs.push("run"), 100);
    debouncer.schedule();
    vi.advanceTimersByTime(50);
    debouncer.schedule();
    vi.advanceTimersByTime(99);
    expect(runs).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(runs).toEqual(["run"]);
  });

  it("cancel drops the pending run; dispose drops later schedules", () => {
    vi.useFakeTimers();
    const runs: string[] = [];
    const debouncer = createDebouncer(() => runs.push("run"), 100);
    debouncer.schedule();
    debouncer.cancel();
    vi.advanceTimersByTime(200);
    expect(runs).toEqual([]);

    debouncer.schedule();
    debouncer.dispose();
    debouncer.schedule();
    vi.advanceTimersByTime(200);
    expect(runs).toEqual([]);
  });
});
