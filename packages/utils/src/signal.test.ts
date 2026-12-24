import { describe, expect, it, vi } from "vitest";
import { DisposableStore } from "./disposable";
import {
  batch,
  computed,
  effect,
  SignalCycleError,
  signal,
  untrack,
} from "./signal";

describe("signal core", () => {
  it("reads and writes synchronously with equality guards", () => {
    const count = signal(1);
    expect(count.get()).toBe(1);
    count.set(2);
    expect(count.get()).toBe(2);
    count.update((value) => value + 3);
    expect(count.get()).toBe(5);

    const saw: number[] = [];
    effect(() => {
      saw.push(count.get());
    });
    expect(saw).toEqual([5]);
    count.set(5);
    expect(saw).toEqual([5]);

    const custom = signal(0, { equals: (a, b) => Math.floor(a) === Math.floor(b) });
    const customSaw: number[] = [];
    effect(() => {
      customSaw.push(custom.get());
    });
    custom.set(0.5);
    custom.set(1);
    expect(customSaw).toEqual([0, 1]);
  });

  it("does not track reads outside a computation or through untrack", () => {
    const source = signal(1);
    const other = signal(10);
    const runs = vi.fn(() => {
      source.get();
      untrack(() => other.get());
    });
    const handle = effect(runs);
    expect(runs).toHaveBeenCalledTimes(1);
    untrack(() => source.get());
    source.set(2);
    expect(runs).toHaveBeenCalledTimes(2);
    other.set(11);
    expect(runs).toHaveBeenCalledTimes(2);
    handle.dispose();
  });

  it("returns stable object identity without cloning", () => {
    const initial = [1, 2];
    const list = signal(initial);
    expect(list.get()).toBe(initial);
    expect(list.get()).toBe(list.get());
    const derived = computed(() => list.get().length);
    expect(derived.get()).toBe(2);
    expect(derived.get()).toBe(2);
  });

  it("propagates glitch-free through diamond dependencies", () => {
    const source = signal(1);
    const doubled = computed(() => source.get() * 2);
    const plusOne = computed(() => source.get() + 1);
    const observations: Array<[number, number]> = [];
    effect(() => {
      observations.push([doubled.get(), plusOne.get()]);
    });
    expect(observations).toEqual([[2, 2]]);
    source.set(2);
    expect(observations).toEqual([
      [2, 2],
      [4, 3],
    ]);
  });

  it("keeps computed values lazy and cached until a dependency changes", () => {
    const source = signal(2);
    const compute = vi.fn(() => source.get() * 3);
    const tripled = computed(compute);
    expect(compute).not.toHaveBeenCalled();
    expect(tripled.get()).toBe(6);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(tripled.get()).toBe(6);
    expect(compute).toHaveBeenCalledTimes(1);
    source.set(4);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(tripled.get()).toBe(12);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("applies the equality guard to computed effects", () => {
    const source = signal(1);
    const clamped = computed(() => Math.min(source.get(), 3));
    const values: number[] = [];
    effect(() => {
      values.push(clamped.get());
    });
    expect(values).toEqual([1]);
    source.set(9);
    expect(values).toEqual([1, 3]);
    source.set(12);
    expect(values).toEqual([1, 3]);
  });

  it("reports computed cycles and recovers after clearing them", () => {
    let cycle = true;
    const a = computed((): number => (cycle ? b.get() : 1));
    const b = computed((): number => a.get());
    expect(() => a.get()).toThrow(SignalCycleError);
    expect(() => b.get()).toThrow(SignalCycleError);
    cycle = false;
    expect(a.get()).toBe(1);
    expect(b.get()).toBe(1);

    const direct = computed((): number => direct.get());
    expect(() => direct.get()).toThrow(SignalCycleError);
  });

  it("coalesces updates in a batch and flushes nested batches once", () => {
    const a = signal(1);
    const b = signal(1);
    const runs: number[] = [];
    effect(() => {
      runs.push(a.get() + b.get());
    });
    expect(runs).toEqual([2]);

    batch(() => {
      a.set(2);
      expect(a.get()).toBe(2);
      batch(() => {
        b.set(10);
      });
      expect(runs).toEqual([2]);
      a.set(3);
    });
    expect(runs).toEqual([2, 13]);
  });

  it("runs cleanup before rerun and on disposal", () => {
    const source = signal(1);
    const events: string[] = [];
    const handle = effect((onCleanup) => {
      const value = source.get();
      events.push(`run:${value}`);
      onCleanup(() => events.push(`cleanup:${value}`));
    });
    source.set(2);
    handle.dispose();
    expect(events).toEqual(["run:1", "cleanup:1", "run:2", "cleanup:2"]);
    handle.dispose();
    expect(events).toEqual(["run:1", "cleanup:1", "run:2", "cleanup:2"]);
    expect(handle.disposed).toBe(true);
  });

  it("supports returning a cleanup function", () => {
    const source = signal(0);
    const cleanups: number[] = [];
    const handle = effect(() => {
      const value = source.get();
      return () => cleanups.push(value);
    });
    source.set(1);
    handle.dispose();
    expect(cleanups).toEqual([0, 1]);
  });

  it("disposes safely from inside an effect", () => {
    const source = signal(0);
    const events: string[] = [];
    let handle: ReturnType<typeof effect> | undefined;
    handle = effect((onCleanup) => {
      const value = source.get();
      events.push(`run:${value}`);
      onCleanup(() => events.push(`cleanup:${value}`));
      if (value === 1) handle?.dispose();
    });
    source.set(1);
    expect(events).toEqual(["run:0", "cleanup:0", "run:1", "cleanup:1"]);
    expect(handle?.disposed).toBe(true);
    source.set(2);
    expect(events).toEqual(["run:0", "cleanup:0", "run:1", "cleanup:1"]);
  });

  it("skips effects queued then disposed before flush and cleans up on store disposal", () => {
    const source = signal(0);
    const store = new DisposableStore();
    const ran = vi.fn();
    const cleaned = vi.fn();
    const handle = effect(
      () => {
        source.get();
        ran();
        return cleaned;
      },
      { store },
    );
    expect(ran).toHaveBeenCalledTimes(1);
    batch(() => {
      source.set(1);
      handle.dispose();
    });
    expect(ran).toHaveBeenCalledTimes(1);
    expect(cleaned).toHaveBeenCalledTimes(1);

    const secondCleanup = vi.fn();
    effect(
      () => {
        source.get();
        return secondCleanup;
      },
      { store },
    );
    store.dispose();
    expect(secondCleanup).toHaveBeenCalledTimes(1);
    source.set(2);
    expect(secondCleanup).toHaveBeenCalledTimes(1);
  });

  it("isolates effect and cleanup errors from other effects", () => {
    const source = signal(1);
    const errors: unknown[] = [];
    const seen: number[] = [];
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      effect(
        () => {
          const value = source.get();
          if (value === 2) throw new Error("boom");
          seen.push(value);
          return () => {
            if (value === 1) throw new Error("cleanup boom");
          };
        },
        { onError: (error) => errors.push(error) },
      );
      effect(
        () => {
          seen.push(source.get() * 10);
        },
        { onError: (error) => errors.push(error) },
      );
      source.set(2);
      expect(seen).toEqual([1, 10, 20]);
      expect(errors.map((error) => (error as Error).message)).toEqual([
        "cleanup boom",
        "boom",
      ]);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("subscribes to signal and computed changes with disposal", () => {
    const source = signal(1);
    const doubled = computed(() => source.get() * 2);
    const immediate: Array<[number, number | undefined]> = [];
    const changes: Array<[number, number | undefined]> = [];
    const computedChanges: number[] = [];

    const stopImmediate = source.subscribe(
      (value, previous) => immediate.push([value, previous]),
      { immediate: true },
    );
    const stop = source.subscribe((value, previous) =>
      changes.push([value, previous]),
    );
    const stopComputed = doubled.subscribe((value) => computedChanges.push(value));

    batch(() => {
      source.set(2);
      source.set(3);
    });
    expect(immediate).toEqual([
      [1, undefined],
      [3, 1],
    ]);
    expect(changes).toEqual([[3, 1]]);
    expect(computedChanges).toEqual([6]);

    stop();
    stopImmediate();
    stopComputed();
    source.set(4);
    expect(changes).toEqual([[3, 1]]);
    expect(computedChanges).toEqual([6]);
  });

  it("supports peek without subscribing the current effect", () => {
    const source = signal(1);
    const runs = vi.fn(() => {
      source.peek();
    });
    const handle = effect(runs);
    expect(runs).toHaveBeenCalledTimes(1);
    source.set(2);
    expect(runs).toHaveBeenCalledTimes(1);
    expect(source.peek()).toBe(2);
    handle.dispose();
  });

  it("updates dynamic dependencies and removes stale subscriptions", () => {
    const useLeft = signal(true);
    const left = signal("a");
    const right = signal("b");
    const seen: string[] = [];
    const handle = effect(() => {
      seen.push(useLeft.get() ? left.get() : right.get());
    });
    expect(seen).toEqual(["a"]);
    left.set("a2");
    expect(seen).toEqual(["a", "a2"]);
    useLeft.set(false);
    expect(seen).toEqual(["a", "a2", "b"]);
    left.set("ignored");
    expect(seen).toEqual(["a", "a2", "b"]);
    right.set("b2");
    expect(seen).toEqual(["a", "a2", "b", "b2"]);
    handle.dispose();
  });

  it("detects runaway effect cycles", () => {
    const count = signal(0);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      expect(() => {
        effect(() => {
          const value = count.get();
          count.set(value + 1);
        });
      }).toThrow(SignalCycleError);
    } finally {
      consoleError.mockRestore();
    }
  });
});
