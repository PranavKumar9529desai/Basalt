import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getGraph } = vi.hoisted(() => ({ getGraph: vi.fn() }));
import type { EngineContext } from "./context";
import { initLoader } from "./loader";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createEndpointTables: () => ({
      bulk: { get_graph: getGraph },
      queries: {},
      hostCommands: {},
    }),
  };
});

const fixture = vi.hoisted(() => ({
  nodeCount: 2,
  paths: ["a.md", "b.md"],
}));

vi.mock("../../lib/graphData", () => ({
  decodeBinaryGraphSnapshot: () => ({
    node_count: fixture.nodeCount,
    edges: new Uint32Array(Math.max(0, (fixture.nodeCount - 1) * 2)),
  }),
  snapshotToGraphData: () => ({
    paths: fixture.paths,
    tags: fixture.paths.map(() => []),
    attach: fixture.paths.map(() => false),
    isTag: fixture.paths.map(() => false),
    isFolder: fixture.paths.map(() => false),
    isUnresolved: fixture.paths.map(() => false),
    leafKinds: fixture.paths.map(() => null),
    edges: new Uint32Array(Math.max(0, (fixture.nodeCount - 1) * 2)),
    edgeWeights: new Float32Array(Math.max(0, fixture.nodeCount - 1)),
    cluster: new Uint32Array(fixture.nodeCount),
    clusterCount: 1,
    adj: fixture.paths.map(() => []),
    forwardAdj: fixture.paths.map(() => []),
    backwardAdj: fixture.paths.map(() => []),
    scaleInputs: new Float32Array(fixture.nodeCount),
    reveal: new Float64Array(fixture.nodeCount),
  }),
}));


class FakeWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    FakeWorker.instances.push(this);
  }
  static instances: FakeWorker[] = [];
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeContext() {
  const setError = vi.fn<(error: string | null) => void>();
  const setLoaded = vi.fn<(loaded: boolean) => void>();
  const rebuild = vi.fn();
  const simDispose = vi.fn();
  const subscriptions = {
    fileChanged: null as (() => void) | null,
    indexingSettled: null as (() => void) | null,
  };
  const visibilityListeners = new Set<(v: boolean) => void>();
  const ctx = {
    timelapseTimerRef: { current: null },
    timelapseProgressRef: { current: null },
    timelapseRevealRef: { current: null },
    syntheticRef: { current: false },
    pathsRef: { current: [] as string[] },
    tagsRef: { current: [] },
    attachRef: { current: [] },
    isTagRef: { current: [] },
    isFolderRef: { current: [] },
    isUnresolvedRef: { current: [] },
    leafKindsRef: { current: [] },
    edgesRef: { current: new Uint32Array(0) },
    edgeWeightsRef: { current: new Float32Array(0) },
    adjRef: { current: [] },
    forwardAdjRef: { current: [] },
    backwardAdjRef: { current: [] },
    scaleInputsRef: { current: new Float32Array(0) },
    revealRef: { current: new Float64Array(0) },
    activeMapRef: { current: [] },
    activeEdgesRef: { current: new Uint32Array(0) },
    activeAdjRef: { current: [] },
    clusterRef: { current: new Uint32Array(0) },
    clusterCountRef: { current: 1 },
    workerRef: { current: null },
    simRef: { current: null },
    rendererRef: { current: { setSimSource: vi.fn() } },
    rebuildRef: { current: rebuild },
    frameRef: { current: null },
    dirtyRef: { current: false },
    onSettledRef: { current: null },
    visibleRef: { current: true },
    visibilityListenersRef: { current: visibilityListeners },
    setError,
    setLoaded,
    onFileChanged: (cb: () => void) => {
      subscriptions.fileChanged = cb;
      return vi.fn();
    },
    onIndexingSettled: (cb: () => void) => {
      subscriptions.indexingSettled = cb;
      return vi.fn();
    },
  } as unknown as EngineContext;
  return { ctx, rebuild, simDispose, subscriptions, visibilityListeners };
}

function bytes(seed: number): Uint8Array {
  // ≥24 bytes so commitSnapshot's minimum-size guard passes (decode is mocked).
  return new Uint8Array([66, 82, 80, seed, ...Array.from({ length: 28 }, () => 1)]);
}

function ok(value: Uint8Array) {
  return { ok: true, value } as never;
}

describe("initLoader freshness + measured engine choice (#496)", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
    } as unknown as ViewServices);
    getGraph.mockReset();
    FakeWorker.instances = [];
    fixture.nodeCount = 2;
    fixture.paths = ["a.md", "b.md"];
    vi.stubGlobal("Worker", FakeWorker);
    // Node-env suite: no localStorage global (readEngineOverride maps that to
    // auto), so stub an empty store to keep the override absent.
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {},
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("unchanged snapshot after a vault batch causes no reseed/re-cool", async () => {
    const { ctx, rebuild, subscriptions } = makeContext();
    getGraph
      .mockResolvedValueOnce(ok(bytes(1)))
      .mockResolvedValueOnce(ok(bytes(1))); // same content, fresh array

    initLoader(ctx);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(ctx.pathsRef.current).toEqual(["a.md", "b.md"]);

    subscriptions.fileChanged?.();
    await vi.waitFor(() => expect(getGraph.mock.calls.length).toBe(2));
    await flushMicrotasks();
    // No second rebuild: adjacency/reseed/re-cool all skipped.
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("changed snapshot still updates", async () => {
    const { ctx, rebuild, subscriptions } = makeContext();
    getGraph
      .mockResolvedValueOnce(ok(bytes(1)))
      .mockResolvedValueOnce(ok(bytes(2)));
    fixture.paths = ["a.md", "b.md"];

    initLoader(ctx);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(FakeWorker.instances.length).toBeGreaterThan(0);

    fixture.paths = ["a.md", "renamed.md"];
    subscriptions.fileChanged?.();
    await vi.waitFor(() => expect(rebuild.mock.calls.length).toBe(2));
    expect(ctx.pathsRef.current).toEqual(["a.md", "renamed.md"]);
  });

  it("falls back to the worker when the measured GPU step busts the budget", async () => {
    const { ctx, rebuild, simDispose } = makeContext();
    // 10k nodes: prediction is in the probe zone (56ms predicted, not decisive).
    fixture.nodeCount = 10_000;
    fixture.paths = Array.from({ length: 10_000 }, (_, i) => `n${i}.md`);
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const sim = {
      dispose: simDispose,
      step: () => {
        clock += 50; // measured step: 50ms > 16.7ms frame budget
      },
      readPositions: () => new Float32Array(0),
    };
    (ctx.simRef as { current: unknown }).current = sim;
    getGraph.mockResolvedValueOnce(ok(bytes(1)));

    initLoader(ctx);
    await flushMicrotasks();
    await flushMicrotasks();
    await flushMicrotasks();

    expect(simDispose).toHaveBeenCalledTimes(1);
    expect(ctx.simRef.current).toBeNull();
    expect(FakeWorker.instances.length).toBeGreaterThan(0);
    // Rebuilt once into GPU, again into the worker after the probe verdict.
    expect(rebuild.mock.calls.length).toBe(2);
  });

  it("keeps the GPU engine when the measured step fits the budget", async () => {
    const { ctx, rebuild, simDispose } = makeContext();
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const sim = {
      dispose: simDispose,
      step: () => {
        clock += 3;
      },
      readPositions: () => new Float32Array(0),
    };
    (ctx.simRef as { current: unknown }).current = sim;
    getGraph.mockResolvedValueOnce(ok(bytes(1)));

    initLoader(ctx);
    await flushMicrotasks();
    await flushMicrotasks();

    expect(simDispose).not.toHaveBeenCalled();
    expect(ctx.simRef.current).toBe(sim);
    expect(FakeWorker.instances).toHaveLength(0);
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("defers the reload while hidden and pulls on visible", async () => {
    vi.useFakeTimers();
    const { ctx, subscriptions, visibilityListeners } = makeContext();
    getGraph
      .mockResolvedValueOnce(ok(bytes(1)))
      .mockResolvedValueOnce(ok(bytes(2)));

    initLoader(ctx);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(getGraph.mock.calls.length).toBe(1);

    ctx.visibleRef.current = false;
    subscriptions.fileChanged?.();
    await vi.advanceTimersByTimeAsync(500);
    expect(getGraph.mock.calls.length).toBe(1);

    ctx.visibleRef.current = true;
    for (const listener of visibilityListeners) listener(true);
    await flushMicrotasks();
    expect(getGraph.mock.calls.length).toBe(2);
  });
});
