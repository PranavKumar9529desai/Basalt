import { describe, expect, it, vi } from "vitest";
import { DisposableStore, toDisposable } from "./disposable";

describe("DisposableStore", () => {
  it("executes synchronous cleanup functions in LIFO order", () => {
    const order: number[] = [];
    const store = new DisposableStore();

    store.add(() => order.push(1));
    store.add({ dispose: () => order.push(2) });
    store.add(toDisposable(() => order.push(3)));

    expect(store.size).toBe(3);
    expect(order).toEqual([]);

    store.dispose();

    expect(order).toEqual([3, 2, 1]);
    expect(store.size).toBe(0);
  });

  it("supports early individual disposal via returned callback", () => {
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    const store = new DisposableStore();

    const unregister1 = store.add(fn1);
    store.add(fn2);

    expect(store.size).toBe(2);
    unregister1();
    expect(fn1).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(1);

    store.dispose();
    expect(fn1).toHaveBeenCalledTimes(1);
    expect(fn2).toHaveBeenCalledTimes(1);
  });

  it("handles async promise unlisteners (simulating Tauri listen())", async () => {
    const store = new DisposableStore();
    const unlisten = vi.fn();

    // Simulate async Tauri listen()
    const listenPromise = Promise.resolve(unlisten);
    store.add(listenPromise);

    await listenPromise;
    expect(store.size).toBe(1);

    store.dispose();
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });

  it("cancels async promise unlisteners immediately if store is disposed before promise resolves", async () => {
    const store = new DisposableStore();
    const unlisten = vi.fn();
    const { promise, resolve } = Promise.withResolvers<() => void>();
    store.add(promise);

    // Dispose store while promise is still in-flight
    store.dispose();
    expect(unlisten).not.toHaveBeenCalled();

    // Promise now resolves after store was already disposed
    resolve(unlisten);
    await Promise.resolve();

    // Must have been immediately unlistened to avoid orphaned IPC leaks
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("attaches and cleans up DOM event listeners", () => {
    const store = new DisposableStore();
    const target = new EventTarget();
    const listener = vi.fn();

    store.addEventListener(target, "custom-event", listener);
    target.dispatchEvent(new Event("custom-event"));
    expect(listener).toHaveBeenCalledTimes(1);

    store.dispose();
    target.dispatchEvent(new Event("custom-event"));
    expect(listener).toHaveBeenCalledTimes(1); // not called again
  });

  it("clears pending timeouts on dispose", () => {
    vi.useFakeTimers();
    try {
      const store = new DisposableStore();
      const callback = vi.fn();

      store.setTimeout(callback, 1000);
      store.dispose();

      vi.advanceTimersByTime(2000);
      expect(callback).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("continues disposing remaining items if one throws", () => {
    const store = new DisposableStore();
    const fn1 = vi.fn();
    const throwingFn = vi.fn(() => {
      throw new Error("Explosion in cleanup");
    });
    const fn2 = vi.fn();

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    store.add(fn1);
    store.add(throwingFn);
    store.add(fn2);

    store.dispose();

    expect(fn2).toHaveBeenCalledTimes(1);
    expect(throwingFn).toHaveBeenCalledTimes(1);
    expect(fn1).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it("supports React StrictMode remount cycles by draining on dispose", () => {
    const store = new DisposableStore();
    const mount1Fn = vi.fn();
    const mount2Fn = vi.fn();

    // Mount 1
    store.add(mount1Fn);
    expect(store.size).toBe(1);

    // StrictMode unmount
    store.dispose();
    expect(mount1Fn).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);

    // Mount 2 (remount)
    store.add(mount2Fn);
    expect(store.size).toBe(1);

    // Final unmount
    store.dispose();
    expect(mount2Fn).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });
});
