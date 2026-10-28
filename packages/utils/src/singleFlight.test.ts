import { describe, expect, it, vi } from "vitest";
import { SingleFlight } from "./singleFlight";

describe("SingleFlight", () => {
  it("coalesces concurrent calls to the same key into a single execution", async () => {
    const flight = new SingleFlight<string>();
    const task = vi.fn(async () => {
      await Promise.resolve();
      return "result-123";
    });

    const [p1, p2, p3] = [
      flight.do("my-key", task),
      flight.do("my-key", task),
      flight.do("my-key", task),
    ];

    expect(flight.isExecuting("my-key")).toBe(true);
    expect(flight.inFlightCount).toBe(1);

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(r1).toBe("result-123");
    expect(r2).toBe("result-123");
    expect(r3).toBe("result-123");
    expect(task).toHaveBeenCalledTimes(1);

    // Evicted after completion
    expect(flight.isExecuting("my-key")).toBe(false);
    expect(flight.inFlightCount).toBe(0);
  });

  it("runs a new execution after the previous one has settled", async () => {
    const flight = new SingleFlight<number>();
    let counter = 0;
    const task = vi.fn(async () => ++counter);

    const first = await flight.do("counter", task);
    expect(first).toBe(1);

    const second = await flight.do("counter", task);
    expect(second).toBe(2);

    expect(task).toHaveBeenCalledTimes(2);
  });

  it("rejects all concurrent callers and evicts key on failure", async () => {
    const flight = new SingleFlight<void>();
    const task = vi.fn(async () => {
      await Promise.resolve();
      throw new Error("Disk read failed");
    });

    const p1 = flight.do("err-key", task);
    const p2 = flight.do("err-key", task);

    await expect(p1).rejects.toThrow("Disk read failed");
    await expect(p2).rejects.toThrow("Disk read failed");
    expect(task).toHaveBeenCalledTimes(1);

    // Must be evicted immediately on error so retries can run
    expect(flight.isExecuting("err-key")).toBe(false);

    // Retry works
    const retryTask = vi.fn(async () => {});
    await flight.do("err-key", retryTask);
    expect(retryTask).toHaveBeenCalledTimes(1);
  });

  it("handles synchronous throw in factory function cleanly", async () => {
    const flight = new SingleFlight<string>();
    const task = vi.fn(() => {
      throw new Error("Synchronous factory error");
    });

    await expect(flight.do("sync-err", task)).rejects.toThrow(
      "Synchronous factory error",
    );
    expect(flight.isExecuting("sync-err")).toBe(false);
  });

  it("supports forget() and clear()", async () => {
    const flight = new SingleFlight<string>();
    const { promise: p1, resolve: r1 } = Promise.withResolvers<string>();
    const { promise: p2, resolve: r2 } = Promise.withResolvers<string>();

    const firstFlight = flight.do("key", () => p1);
    expect(flight.isExecuting("key")).toBe(true);

    flight.forget("key");
    expect(flight.isExecuting("key")).toBe(false);

    // New request can now start even while p1 is still resolving
    const secondFlight = flight.do("key", () => p2);
    expect(flight.isExecuting("key")).toBe(true);

    r1("val-1");
    r2("val-2");

    expect(await firstFlight).toBe("val-1");
    expect(await secondFlight).toBe("val-2");
  });
});
