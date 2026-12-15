import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Fake-delegate test for the budgeted tick loop (review-standards Rule 3):
 * slices report `done=0` across ticks; pause mid-flight then resume
 * finishes the same step.
 */
const fake = vi.hoisted(() => {
  const state = {
    slices: 0,
    nowMs: 0,
    alpha: 0.1,
    alwaysZero: false,
    posted: [] as unknown[],
    scope: null as unknown as {
      onmessage: ((e: { data: unknown }) => Promise<void>) | null;
      postMessage: (msg: unknown) => void;
    },
  };
  const exports = {
    graph_alloc_edges: () => 8,
    graph_build: () => 0,
    graph_seed: () => undefined,
    graph_step: () => undefined,
    // Two slices per completed step; each slice "costs" 10 ms of worker
    // time so the 8 ms tick budget breaks mid-step.
    graph_step_budgeted: () => {
      state.slices += 1;
      state.nowMs += 10;
      if (state.alwaysZero) return 0;
      return state.slices % 2 === 0 ? 1 : 0;
    },
    graph_node_count: () => 2,
    graph_positions_ptr: () => 0,
    graph_alpha: () => state.alpha,
    graph_reheat: () => undefined,
    graph_set_position: () => 0,
    graph_unpin: () => undefined,
    graph_set_params: () => 0,
    memory: { buffer: new ArrayBuffer(64) },
  };
  state.scope = {
    onmessage: null,
    postMessage: (msg: unknown) => {
      state.posted.push(msg);
    },
  };
  return { state, exports };
});

vi.mock("../components/graph_sim.wasm?init", () => ({
  default: async () => ({ exports: fake.exports }),
}));

describe("graphWorker budgeted tick loop", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    fake.state.slices = 0;
    fake.state.alwaysZero = false;
    fake.state.nowMs = 0;
    fake.state.posted.length = 0;
    fake.state.scope.onmessage = null;
    (globalThis as { self?: unknown }).self = fake.state.scope;
    vi.spyOn(performance, "now").mockImplementation(() => fake.state.nowMs);
    await import("./graphWorker");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function dispatch(data: unknown): Promise<void> {
    await fake.state.scope.onmessage?.({ data });
  }

  it("posts no frame until the budgeted step completes, then resumes after pause", async () => {
    await dispatch({
      action: "build",
      nodeCount: 2,
      edges: new Uint32Array([0, 1]),
    });
    // First tick broke mid-step (10 ms slice > 8 ms tick budget): no frame.
    expect(fake.state.slices).toBe(1);
    expect(fake.state.posted).toHaveLength(0);

    // Pause mid-flight: pending tick is cancelled.
    await dispatch({ action: "pause" });
    await vi.advanceTimersByTimeAsync(50);
    expect(fake.state.slices).toBe(1);

    // Resume finishes the same step and posts exactly one frame.
    await dispatch({ action: "resume" });
    expect(fake.state.posted).toHaveLength(1);
    const frame = fake.state.posted[0] as {
      nodeCount: number;
      positions: Float32Array;
    };
    expect(frame.nodeCount).toBe(2);
    expect(frame.positions).toHaveLength(4);
  });

  it("always-zero delegate: one slice per tick, never posts a frame", async () => {
    fake.state.alwaysZero = true;
    await dispatch({
      action: "build",
      nodeCount: 2,
      edges: new Uint32Array([0, 1]),
    });
    // The 8 ms tick budget breaks after the first 10 ms slice — without
    // the break this build dispatch alone would spin forever.
    expect(fake.state.slices).toBe(1);
    expect(fake.state.posted).toHaveLength(0);

    await vi.runOnlyPendingTimersAsync();
    expect(fake.state.slices).toBe(2);
    expect(fake.state.posted).toHaveLength(0);

    await vi.runOnlyPendingTimersAsync();
    expect(fake.state.slices).toBe(3);
    expect(fake.state.posted).toHaveLength(0);
  });
});
