import { describe, expect, it, vi } from "vitest";
import { Throttler } from "./throttler";

describe("Throttler", () => {
  it("executes a task immediately when idle", async () => {
    const throttler = new Throttler();
    const task = vi.fn(async () => "result-1");

    expect(throttler.isBusy).toBe(false);
    const p = throttler.queue(task);
    expect(throttler.isBusy).toBe(true);

    const res = await p;
    expect(res).toBe("result-1");
    expect(throttler.isBusy).toBe(false);
  });

  it("collapses intermediate tasks and executes only the latest queued task", async () => {
    const throttler = new Throttler();
    const { promise: p1, resolve: r1 } = Promise.withResolvers<string>();
    const task1 = vi.fn(() => p1);

    const task2 = vi.fn(async () => "result-2");
    const task3 = vi.fn(async () => "result-3");
    const task4 = vi.fn(async () => "result-4");

    const run1 = throttler.queue(task1);
    expect(task1).toHaveBeenCalledTimes(1);

    // Queue 2, 3, and 4 while 1 is active
    const run2 = throttler.queue(task2);
    const run3 = throttler.queue(task3);
    const run4 = throttler.queue(task4);

    expect(task2).not.toHaveBeenCalled();
    expect(task3).not.toHaveBeenCalled();
    expect(task4).not.toHaveBeenCalled();

    // Resolve task 1
    r1("result-1");
    expect(await run1).toBe("result-1");

    // Task 2 and 3 must have been superseded
    await expect(run2).rejects.toThrow("Superseded by newer task");
    await expect(run3).rejects.toThrow("Superseded by newer task");
    expect(task2).not.toHaveBeenCalled();
    expect(task3).not.toHaveBeenCalled();

    // Task 4 must have executed
    expect(await run4).toBe("result-4");
    expect(task4).toHaveBeenCalledTimes(1);
    expect(throttler.isBusy).toBe(false);
  });

  it("rejects tasks when disposed", async () => {
    const throttler = new Throttler();
    throttler.dispose();

    expect(throttler.isDisposed).toBe(true);
    await expect(throttler.queue(async () => "test")).rejects.toThrow(
      "Throttler is disposed",
    );
  });
});
