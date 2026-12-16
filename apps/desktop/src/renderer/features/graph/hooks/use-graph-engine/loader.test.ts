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


function deferredOutcome() {
  return Promise.withResolvers<{
    ok: boolean;
    value?: Uint8Array;
    error?: { code: string; endpoint: string; message: string };
  }>();
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeContext() {
  const setError = vi.fn<(error: string | null) => void>();
  const setLoaded = vi.fn<(loaded: boolean) => void>();
  const subscriptions = {
    fileChanged: null as (() => void) | null,
    indexingSettled: null as (() => void) | null,
  };
  const unlistenFileChanged = vi.fn();
  const unlistenSettled = vi.fn();
  const pathsRef = { current: ["stale.md"] };
  const ctx = {
    timelapseTimerRef: { current: null },
    timelapseProgressRef: { current: null },
    timelapseRevealRef: { current: null },
    syntheticRef: { current: true },
    pathsRef,
    tagsRef: { current: [["tag"]] },
    attachRef: { current: [false] },
    isTagRef: { current: [false] },
    isFolderRef: { current: [false] },
    isUnresolvedRef: { current: [false] },
    leafKindsRef: { current: [null] },
    edgesRef: { current: new Uint32Array([0, 0]) },
    edgeWeightsRef: { current: new Float32Array([1]) },
    adjRef: { current: [[1]] },
    forwardAdjRef: { current: [[]] },
    backwardAdjRef: { current: [[]] },
    scaleInputsRef: { current: new Float32Array([1]) },
    revealRef: { current: new Float64Array([1]) },
    activeMapRef: { current: [0] },
    activeEdgesRef: { current: new Uint32Array([0, 0]) },
    activeAdjRef: { current: [[1]] },
    clusterRef: { current: new Uint32Array([0]) },
    clusterCountRef: { current: 1 },
    workerRef: { current: null },
    simRef: { current: null },
    rendererRef: { current: null },
    rebuildRef: { current: vi.fn() },
    frameRef: { current: null },
    dirtyRef: { current: false },
    setError,
    setLoaded,
    onFileChanged: (cb: () => void) => {
      subscriptions.fileChanged = cb;
      return unlistenFileChanged;
    },
    onIndexingSettled: (cb: () => void) => {
      subscriptions.indexingSettled = cb;
      return unlistenSettled;
    },
  } as unknown as EngineContext;
  const errorMessages = (): Array<string | null> =>
    setError.mock.calls.map(([message]) => message);
  return {
    ctx,
    pathsRef,
    setError,
    setLoaded,
    subscriptions,
    unlistenFileChanged,
    unlistenSettled,
    errorMessages,
  };
}

describe("initLoader", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
    } as unknown as ViewServices);
    getGraph.mockReset();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    vi.useRealTimers();
  });

  it("indexing-settled clears held data and supersedes the in-flight load", async () => {
    const first = deferredOutcome();
    const second = deferredOutcome();
    getGraph
      .mockImplementationOnce(() => first.promise as never)
      .mockImplementationOnce(() => second.promise as never);
    const fixture = makeContext();
    initLoader(fixture.ctx);
    expect(getGraph.mock.calls).toHaveLength(1);

    fixture.subscriptions.indexingSettled?.();
    expect(fixture.pathsRef.current).toEqual([]);
    expect(getGraph.mock.calls).toHaveLength(2);

    second.resolve({ ok: true, value: new Uint8Array(4) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual([
      null,
      "No graph data returned from vault",
    ]);

    first.resolve({ ok: true, value: new Uint8Array(4) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual([
      null,
      "No graph data returned from vault",
    ]);
  });

  it("retries stale_generation through bulk and keeps held data on a terminal outcome failure", async () => {
    getGraph
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "stale_generation",
          endpoint: "get_graph",
          message: "stale generation",
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "internal",
          endpoint: "get_graph",
          message: "core exploded",
        },
      });
    const fixture = makeContext();
    initLoader(fixture.ctx);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(getGraph.mock.calls).toHaveLength(2);
    expect(fixture.errorMessages()).toEqual(["internal: core exploded"]);
    expect(fixture.pathsRef.current).toEqual(["stale.md"]);
  });

  it("destroy unsubscribes and drops the in-flight response", async () => {
    const pending = deferredOutcome();
    getGraph.mockImplementationOnce(() => pending.promise as never);
    const fixture = makeContext();
    const loader = initLoader(fixture.ctx);
    loader.destroy();
    expect(fixture.unlistenFileChanged.mock.calls).toHaveLength(1);
    expect(fixture.unlistenSettled.mock.calls).toHaveLength(1);

    pending.resolve({ ok: true, value: new Uint8Array(4) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual([]);
  });

  it("file-changed reloads after the debounce window and supersedes the earlier load", async () => {
    vi.useFakeTimers();
    const first = deferredOutcome();
    const second = deferredOutcome();
    getGraph
      .mockImplementationOnce(() => first.promise as never)
      .mockImplementationOnce(() => second.promise as never);
    const fixture = makeContext();
    initLoader(fixture.ctx);
    expect(getGraph.mock.calls).toHaveLength(1);

    fixture.subscriptions.fileChanged?.();
    expect(getGraph.mock.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(getGraph.mock.calls).toHaveLength(2);

    second.resolve({
      ok: false,
      error: {
        code: "internal",
        endpoint: "get_graph",
        message: "down",
      },
    });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual(["internal: down"]);

    first.resolve({ ok: true, value: new Uint8Array(4) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual(["internal: down"]);
  });
});
