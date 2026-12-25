import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openSession, closeSession } = vi.hoisted(() => ({
  openSession: vi.fn(),
  closeSession: vi.fn(async (_args: { sessionId: string }) => ({
    ok: true,
    value: true,
  })),
}));
import type { EngineContext } from "./context";
import { initLoader } from "./loader";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
import { SpatialGrid } from "../../lib/spatialGrid";
import { FALLBACK_COLORS } from "../../lib/themeColors";
import { GraphSessionService } from "../../lib/graphSessionService";

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createEndpointTables: () => ({
      bulk: { graph_session_open: openSession },
      queries: { graph_session_close: closeSession },
      hostCommands: {},
    }),
  };
});

function deferredOutcome() {
  return Promise.withResolvers<{
    ok: boolean;
    value?: Uint8Array;
    error?: { code: string; message: string; endpoint?: string };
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
  const graphSessions = new GraphSessionService({
    open: async (args) => {
      const outcome = (await openSession(args)) as {
        ok: boolean;
        value?: Uint8Array;
        error?: { code: string; message: string };
      };
      if (!outcome.ok) {
        throw new Error(
          `${outcome.error?.code ?? "error"}: ${outcome.error?.message ?? "failed"}`,
        );
      }
      return outcome.value!;
    },
    step: async () => new Uint8Array(0),
    close: async (sessionId) => {
      const outcome = await closeSession({ sessionId });
      return outcome.ok && outcome.value;
    },
  });
  const ctx = {
    sessionIdRef: { current: "" },
    leafIdRef: { current: "loader-test-leaf" },
    graphSessionsRef: { current: graphSessions },
    openSessionRef: { current: async () => {} },
    settledRef: { current: false },
    landmarkScoresRef: { current: new Float32Array(0) },
    colorGroupIndicesRef: { current: new Uint8Array(0) },
    edgeFoldersRef: { current: new Float32Array(0) },
    edgeDuplicatesRef: { current: new Float32Array(0) },
    hoverFadeRef: { current: 0 },
    hoverRef: { current: -1 },
    hoverEdgeFullRef: { current: -1 },
    flagsRef: { current: new Float32Array(0) },
    flagsDirtyRef: { current: false },
    edgeFlagsRef: { current: new Float32Array(0) },
    edgeFlagsDirtyRef: { current: false },
    nodeAlphaBaseRef: { current: new Float32Array(0) },
    themeColorsRef: { current: FALLBACK_COLORS },
    timelapseTimerRef: { current: null },
    timelapseProgressRef: { current: null },
    timelapseRevealRef: { current: null },
    pathsRef,
    tagsRef: { current: [] },
    attachRef: { current: [false] },
    isTagRef: { current: [false] },
    isFolderRef: { current: [false] },
    isUnresolvedRef: { current: [false] },
    leafKindsRef: { current: [null] },
    edgesRef: { current: new Uint32Array(0) },
    edgeWeightsRef: { current: new Float32Array(0) },
    adjRef: { current: [[]] },
    forwardAdjRef: { current: [[]] },
    backwardAdjRef: { current: [[]] },
    sizesRef: { current: new Float32Array(0) },
    revealRef: { current: new Float64Array(0) },
    activeMapRef: { current: [0] },
    activeEdgesRef: { current: new Uint32Array(0) },
    activeAdjRef: { current: [[]] },
    activeEdgeAdjRef: { current: [[]] },
    clusterRef: { current: new Uint32Array(0) },
    spatialGridRef: { current: new SpatialGrid() },
    rendererRef: { current: null },
    glRef: { current: null },
    viewRef: { current: { scale: 1, ox: 0, oy: 0, placed: false } },
    frameRef: { current: null },
    lastArrowFrameRef: { current: null },
    dirtyRef: { current: false },
    visibleRef: { current: true },
    visibilityListenersRef: { current: new Set() },
    controls: {
      current: {
        query: "",
        local: false,
        showOrphans: true,
        showTags: false,
        showFolders: false,
        showAttach: false,
        localDepth: 1,
        localRoot: null,
        activeNotePath: null,
      },
    },
    setError,
    setLoaded,
    setHover: vi.fn(),
    setPreview: vi.fn(),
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
    openSession.mockReset();
    closeSession.mockReset();
    closeSession.mockResolvedValue({ ok: true, value: true });
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    vi.useRealTimers();
  });

  it("indexing-settled supersedes the in-flight load", async () => {
    const first = deferredOutcome();
    const second = deferredOutcome();
    let openCalls = 0;
    openSession
      .mockImplementationOnce(() => {
        openCalls++;
        return first.promise as never;
      })
      .mockImplementationOnce(() => {
        openCalls++;
        return second.promise as never;
      });
    const fixture = makeContext();
    initLoader(fixture.ctx);
    expect(openCalls).toBe(1);

    fixture.subscriptions.indexingSettled?.();
    expect(openCalls).toBe(2);

    second.resolve({ ok: true, value: new Uint8Array(0) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual([
      null,
      "No graph data returned from vault",
    ]);

    first.resolve({ ok: true, value: new Uint8Array(0) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual([
      null,
      "No graph data returned from vault",
    ]);
  });

  it("destroy unsubscribes, drops in-flight response, and closes session", async () => {
    const pending = deferredOutcome();
    let closedSession: string | null = null;
    openSession.mockImplementationOnce(() => pending.promise as never);
    closeSession.mockImplementationOnce(async (args: { sessionId: string }) => {
      closedSession = args.sessionId;
      return { ok: true, value: true };
    });
    const fixture = makeContext();
    const loader = initLoader(fixture.ctx);
    loader.destroy();
    expect(fixture.unlistenFileChanged.mock.calls.length).toBe(1);
    expect(fixture.unlistenSettled.mock.calls.length).toBe(1);
    expect(closedSession).toBe(fixture.ctx.sessionIdRef.current);

    pending.resolve({ ok: true, value: new Uint8Array(0) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual([]);
  });

  it("file-changed reloads after the debounce window and supersedes earlier load", async () => {
    vi.useFakeTimers();
    const first = deferredOutcome();
    const second = deferredOutcome();
    let openCalls = 0;
    openSession
      .mockImplementationOnce(() => {
        openCalls++;
        return first.promise as never;
      })
      .mockImplementationOnce(() => {
        openCalls++;
        return second.promise as never;
      });
    const fixture = makeContext();
    initLoader(fixture.ctx);
    expect(openCalls).toBe(1);

    fixture.subscriptions.fileChanged?.();
    expect(openCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(openCalls).toBe(2);

    second.resolve({
      ok: false,
      error: {
        code: "internal",
        message: "down",
      },
    });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual(["internal: down"]);

    first.resolve({ ok: true, value: new Uint8Array(0) });
    await flushMicrotasks();
    expect(fixture.errorMessages()).toEqual(["internal: down"]);
  });
});
