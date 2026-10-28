import { describe, expect, it, vi } from "vitest";
import { Emitter } from "./event";

describe("Emitter", () => {
  it("delivers events to subscribers with payload", () => {
    const emitter = new Emitter<number>();
    const received: number[] = [];

    const sub = emitter.event((n) => received.push(n));
    emitter.fire(1);
    emitter.fire(2);

    expect(received).toEqual([1, 2]);

    sub.dispose();
    emitter.fire(3);
    expect(received).toEqual([1, 2]);
  });

  it("isolates throwing listeners so subsequent listeners still run", () => {
    const emitter = new Emitter<string>();
    const fn1 = vi.fn(() => {
      throw new Error("Subscriber crash");
    });
    const fn2 = vi.fn();

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    emitter.event(fn1);
    emitter.event(fn2);

    emitter.fire("test");

    expect(fn1).toHaveBeenCalledTimes(1);
    expect(fn2).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it("handles a listener unsubscribing itself during emission", () => {
    const emitter = new Emitter<void>();
    let count = 0;

    let sub = emitter.event(() => {
      count++;
      sub.dispose();
    });

    emitter.fire();
    expect(count).toBe(1);

    emitter.fire();
    expect(count).toBe(1);
  });

  it("handles a listener unsubscribing a subsequent listener during emission", () => {
    const emitter = new Emitter<void>();
    const fn2 = vi.fn();

    let sub2 = emitter.event(fn2);
    emitter.event(() => {
      sub2.dispose();
    });

    // Reorder: first listener disposes second
    const e2 = new Emitter<void>();
    const secondFn = vi.fn();
    let subSecond!: { dispose(): void };

    e2.event(() => {
      subSecond.dispose();
    });
    subSecond = e2.event(secondFn);

    e2.fire();
    expect(secondFn).not.toHaveBeenCalled();
  });

  it("does not invoke listeners added during emission in the current tick", () => {
    const emitter = new Emitter<void>();
    const lateFn = vi.fn();

    emitter.event(() => {
      emitter.event(lateFn);
    });

    emitter.fire();
    expect(lateFn).not.toHaveBeenCalled();

    emitter.fire();
    expect(lateFn).toHaveBeenCalledTimes(1);
  });

  it("clears listeners and seals on dispose", () => {
    const emitter = new Emitter<string>();
    const fn = vi.fn();

    emitter.event(fn);
    expect(emitter.size).toBe(1);

    emitter.dispose();
    expect(emitter.size).toBe(0);
    expect(emitter.isDisposed).toBe(true);

    emitter.fire("ignored");
    expect(fn).not.toHaveBeenCalled();

    // Adding to disposed emitter is a safe no-op
    const noopSub = emitter.event(fn);
    expect(emitter.size).toBe(0);
    noopSub.dispose();
  });
});
