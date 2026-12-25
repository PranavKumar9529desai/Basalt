import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openSession, closeSession } = vi.hoisted(() => ({
  openSession: vi.fn(),
  closeSession: vi.fn(async () => ({ ok: true, value: true })),
}));
import type { EngineContext } from "./context";
import { initLoader } from "./loader";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
import { OPEN_HEADER_BYTES } from "../../lib/graphSessionWire";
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

function encodeUnchanged(positions: number[], alpha = 0.01, settled = true): Uint8Array {
  const nodeCount = positions.length / 2;
  const buf = new Uint8Array(OPEN_HEADER_BYTES + positions.length * 4);
  buf.set([66, 71, 83, 49], 0); // "BGS1"
  const view = new DataView(buf.buffer);
  view.setUint32(4, 1, true);
  view.setUint32(8, nodeCount, true);
  view.setUint32(12, 0, true);
  view.setBigUint64(16, 1n, true);
  view.setFloat32(24, alpha, true);
  buf[28] = settled ? 1 : 0;
  buf[29] = 1; // unchanged
  view.setInt32(32, -1, true);
  positions.forEach((v, i) => view.setFloat32(OPEN_HEADER_BYTES + i * 4, v, true));
  return buf;
}

function makeFullSession(paths: string[], alpha = 0.5, settled = false): Uint8Array {
  const enc = new TextEncoder();
  const pathChunks = paths.map((p) => {
    const b = enc.encode(p);
    const out = new Uint8Array(2 + b.byteLength);
    new DataView(out.buffer).setUint16(0, b.byteLength, true);
    out.set(b, 2);
    return out;
  });
  const pathBytesLen = pathChunks.reduce((s, c) => s + c.byteLength, 0);
  const n = paths.length;
  // positions(8) + sizes(4) + landmarkScores(4) + revealTimes(4) + clusters(4) + colorGroup(1) + nodeFlags(1) = 26 bytes/node
  const total = OPEN_HEADER_BYTES + n * 26 + pathBytesLen;
  const buf = new Uint8Array(total);
  buf.set([66, 71, 83, 49], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(4, 1, true);
  view.setUint32(8, n, true);
  view.setUint32(12, 0, true);
  view.setBigUint64(16, 2n, true);
  view.setFloat32(24, alpha, true);
  buf[28] = settled ? 1 : 0;
  buf[29] = 0; // full
  view.setInt32(32, -1, true);
  let off = OPEN_HEADER_BYTES + n * 26;
  for (const chunk of pathChunks) {
    buf.set(chunk, off);
    off += chunk.byteLength;
  }
  return buf;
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
  const visibilityListeners = new Set<(v: boolean) => void>();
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
    close: async () => {
      await closeSession();
      return true;
    },
  });
  const ctx = {
    sessionIdRef: { current: "" },
    leafIdRef: { current: "loader-freshness-leaf" },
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
    sizesRef: { current: new Float32Array(0) },
    revealRef: { current: new Float64Array(0) },
    activeMapRef: { current: [] },
    activeEdgesRef: { current: new Uint32Array(0) },
    activeAdjRef: { current: [] },
    activeEdgeAdjRef: { current: [] },
    clusterRef: { current: new Uint32Array(0) },
    spatialGridRef: { current: new SpatialGrid() },
    rendererRef: { current: null },
    glRef: { current: null },
    viewRef: { current: { scale: 1, ox: 0, oy: 0, placed: false } },
    frameRef: { current: null },
    lastArrowFrameRef: { current: null },
    dirtyRef: { current: false },
    visibleRef: { current: true },
    visibilityListenersRef: { current: visibilityListeners },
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
      return vi.fn();
    },
    onIndexingSettled: (cb: () => void) => {
      subscriptions.indexingSettled = cb;
      return vi.fn();
    },
  } as unknown as EngineContext;
  return { ctx, subscriptions, visibilityListeners, setError };
}

describe("initLoader session freshness", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
    } as unknown as ViewServices);
    openSession.mockReset();
    closeSession.mockReset();
    closeSession.mockResolvedValue({ ok: true, value: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("handles unchanged BGS1 response without clearing existing paths", async () => {
    const { ctx, subscriptions } = makeContext();
    openSession
      .mockResolvedValueOnce({ ok: true, value: makeFullSession(["a.md", "b.md"]) })
      .mockResolvedValueOnce({ ok: true, value: encodeUnchanged([1, 2, 3, 4], 0.001, true) });

    initLoader(ctx);
    await flushMicrotasks();
    expect(ctx.pathsRef.current).toEqual(["a.md", "b.md"]);

    subscriptions.fileChanged?.();
    await vi.waitFor(() => expect(openSession).toHaveBeenCalledTimes(2));
    await flushMicrotasks();
    expect(ctx.pathsRef.current).toEqual(["a.md", "b.md"]);
    expect(ctx.settledRef.current).toBe(true);
    expect(Array.from(ctx.frameRef.current!.positions)).toEqual([1, 2, 3, 4]);
  });

  it("updates paths when a changed full BGS1 payload arrives", async () => {
    const { ctx, subscriptions } = makeContext();
    openSession
      .mockResolvedValueOnce({ ok: true, value: makeFullSession(["a.md", "b.md"]) })
      .mockResolvedValueOnce({ ok: true, value: makeFullSession(["a.md", "renamed.md"]) });

    initLoader(ctx);
    await flushMicrotasks();
    expect(ctx.pathsRef.current).toEqual(["a.md", "b.md"]);

    subscriptions.fileChanged?.();
    await vi.waitFor(() => expect(ctx.pathsRef.current).toEqual(["a.md", "renamed.md"]));
  });

  it("defers refresh while hidden and pulls on visible", async () => {
    vi.useFakeTimers();
    const { ctx, subscriptions, visibilityListeners } = makeContext();
    openSession
      .mockResolvedValueOnce({ ok: true, value: makeFullSession(["a.md"]) })
      .mockResolvedValueOnce({ ok: true, value: makeFullSession(["a.md", "b.md"]) });

    initLoader(ctx);
    await flushMicrotasks();
    expect(openSession).toHaveBeenCalledTimes(1);

    ctx.visibleRef.current = false;
    subscriptions.fileChanged?.();
    await vi.advanceTimersByTimeAsync(500);
    expect(openSession).toHaveBeenCalledTimes(1);

    ctx.visibleRef.current = true;
    for (const listener of visibilityListeners) listener(true);
    await flushMicrotasks();
    expect(openSession).toHaveBeenCalledTimes(2);
  });
});
