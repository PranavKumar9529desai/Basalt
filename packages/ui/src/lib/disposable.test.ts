import { describe, expect, it, vi } from "vitest";
import { DisposableStore, toDisposable } from "./disposable";

describe("DisposableStore", () => {
  it("executes cleanup functions in LIFO order", () => {
    const order: number[] = [];
    const store = new DisposableStore();

    store.add(() => order.push(1));
    store.add({ dispose: () => order.push(2) });
    store.add(toDisposable(() => order.push(3)));

    expect(order).toEqual([]);
    store.dispose();
    expect(order).toEqual([3, 2, 1]);
    expect(store.isDisposed).toBe(true);
  });

  it("immediately disposes items registered after store is disposed", () => {
    const store = new DisposableStore();
    store.dispose();

    const fn = vi.fn();
    store.add(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("clears items without marking store disposed permanently", () => {
    const fn1 = vi.fn();
    const fn2 = vi.fn();
    const store = new DisposableStore();

    store.add(fn1);
    store.clear();
    expect(fn1).toHaveBeenCalledTimes(1);
    expect(store.isDisposed).toBe(false);

    store.add(fn2);
    expect(fn2).not.toHaveBeenCalled();
    store.dispose();
    expect(fn2).toHaveBeenCalledTimes(1);
    expect(store.isDisposed).toBe(true);
  });
});
