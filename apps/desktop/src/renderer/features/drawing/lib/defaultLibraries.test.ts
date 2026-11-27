import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const idle = vi.hoisted(() => ({ callbacks: [] as Array<() => void> }));

beforeEach(() => {
  vi.resetModules();
  idle.callbacks = [];
  Object.defineProperty(window, "requestIdleCallback", {
    configurable: true,
    value: (cb: () => void) => {
      idle.callbacks.push(cb);
      return 1;
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, "requestIdleCallback");
});

async function loadModules() {
  const libraries = await import("./defaultLibraries");
  const hook = await import("./benchHook");
  return { libraries, hook };
}

function fakeApi() {
  return { updateLibrary: vi.fn(async () => {}) };
}

type Api = Parameters<
  Awaited<ReturnType<typeof loadModules>>["libraries"]["scheduleDefaultLibrarySeed"]
>[0];

describe("scheduleDefaultLibrarySeed", () => {
  it("queues no idle work while a drawing benchmark run is active", async () => {
    const { libraries, hook } = await loadModules();
    hook.setDrawingBenchActiveProbe(() => true);
    const api = fakeApi();

    libraries.scheduleDefaultLibrarySeed(api as unknown as Api);

    expect(idle.callbacks).toHaveLength(0);
    expect(api.updateLibrary).not.toHaveBeenCalled();
  });

  it("drops a queued task if a run starts before it fires", async () => {
    const { libraries, hook } = await loadModules();
    hook.setDrawingBenchActiveProbe(() => false);
    const api = fakeApi();

    libraries.scheduleDefaultLibrarySeed(api as unknown as Api);
    expect(idle.callbacks).toHaveLength(1);

    hook.setDrawingBenchActiveProbe(() => true);
    idle.callbacks[0]!();

    expect(api.updateLibrary).not.toHaveBeenCalled();
  });

  it("seeds the library on an idle callback outside a benchmark run", async () => {
    const { libraries, hook } = await loadModules();
    hook.setDrawingBenchActiveProbe(() => false);
    const api = fakeApi();

    libraries.scheduleDefaultLibrarySeed(api as unknown as Api);
    idle.callbacks[0]!();

    await vi.waitFor(() => {
      expect(api.updateLibrary).toHaveBeenCalledWith({
        libraryItems: expect.any(Array),
        merge: true,
        prompt: false,
      });
    });
  });
});
