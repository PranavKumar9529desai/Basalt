/**
 * Graph view benchmark spec (ADR-045) — the live vault note-link graph on
 * the real 25k vault. Measures the surfaces that were flagged "almost
 * non-usable at 25k":
 *   - open-cold: worker boot (wasm lazy init) + binary snapshot reload +
 *     rebuild + first sim frame + first painted frame — per rep the kernel
 *     remounts the leaf, so every rep is a cold open;
 *   - pan / zoom: main-thread camera transform + 25k-node re-raster;
 *   - drag: GPU pick + worker pin round-trip (alpha restart + tick + post);
 *   - layout-settle: full force-sim convergence (alpha → ≤ 0.03).
 *
 * Synthetic input: real MouseEvent/WheelEvent dispatched on the live canvas
 * (bubbling to the engine's window listeners), flowing through the genuine
 * handlers — no internal shortcuts. The engine's frame stream is tapped via
 * the benchState seam (loader.ts emits, hook.ts registers the live handle).
 *
 * NOTE: dev StrictMode double-mounts the graph leaf, inflating open-cold
 * (two worker boots). Run the VITE_BENCH=1 prod bin for representative
 * cold-open numbers.
 */
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { benchTrace } from "@workspace/benchmarks/openTrace";
import type { SurfaceSpec } from "@workspace/benchmarks/spec";
import { frame } from "@workspace/ui/components/benchmarkTiming";
import { toScreen } from "./geometry";
import {
  getGraphFrameSeq,
  graphBenchHandle,
  nextGraphFrame,
  resetGraphBenchState,
  type GraphBenchHandle,
} from "./benchState";

const SETTLE_ALPHA = 0.03;

let benchmarkEndpoints: (() => EndpointTables) | null = null;

export function configureGraphBenchmarkEndpoints(
  getEndpoints: (() => EndpointTables) | null,
): void {
  benchmarkEndpoints = getEndpoints;
}

let mountRepCounter = 0;

function dispatchMouse(
  canvas: HTMLCanvasElement,
  type: "mousedown" | "mousemove" | "mouseup",
  clientX: number,
  clientY: number,
): void {
  canvas.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      button: 0,
      clientX,
      clientY,
    }),
  );
}

/** Wait until the sim converges (alpha ≤ target). Reads the LAST frame from
 *  the handle on a sleep cadence instead of waiting for a NEW frame: the
 *  worker goes silent once converged, so nextGraphFrame would hang to the
 *  timeout on a healthy settle. */
async function waitForAlpha(
  leaf: GraphBenchHandle,
  target: number,
  timeoutMs: number,
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (leaf.isSettled?.(target)) return;
    const f = leaf.frame();
    if (f && f.alpha <= target) return;
    if (performance.now() >= deadline) {
      throw new Error(`graph frame timeout after ${timeoutMs}ms`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
}

function findTargetNode(
  positions: Float32Array,
  nodeCount: number,
  v: Parameters<typeof toScreen>[2],
  W: number,
  H: number,
): { targetSx: number; targetSy: number; targetNodeIdx: number } {
  let targetSx = W / 2;
  let targetSy = H / 2;
  let bestDist = Infinity;
  let targetNodeIdx = -1;

  for (let i = 0; i < nodeCount; i++) {
    const [sx, sy] = toScreen(positions[i * 2], positions[i * 2 + 1], v);
    if (sx >= 40 && sx <= W - 40 && sy >= 40 && sy <= H - 40) {
      const dist = Math.hypot(sx - W / 2, sy - H / 2);
      if (dist < bestDist) {
        bestDist = dist;
        targetSx = sx;
        targetSy = sy;
        targetNodeIdx = i;
      }
    }
  }
  if (targetNodeIdx !== -1) return { targetSx, targetSy, targetNodeIdx };

  for (let i = 0; i < nodeCount; i++) {
    const [sx, sy] = toScreen(positions[i * 2], positions[i * 2 + 1], v);
    const dist = Math.hypot(sx - W / 2, sy - H / 2);
    if (dist < bestDist) {
      bestDist = dist;
      targetSx = sx;
      targetSy = sy;
      targetNodeIdx = i;
    }
  }
  return { targetSx, targetSy, targetNodeIdx };
}

export const graphBenchSpec: SurfaceSpec<GraphBenchHandle, unknown> = {
  /**
   * Cold open: open the view tab (kernel tracks it for teardown), wait for
   * the worker's first sim frame (wasm boot + snapshot decode + rebuild +
   * first tick), then the handle, then one paint.
   */
  mount: async (h) => {
    resetGraphBenchState();
    if (!benchTrace.isEnabled() || benchTrace.getWindows().length === 0) {
      mountRepCounter = 0;
      if (!benchTrace.isEnabled()) await benchTrace.setEnabled(true);
      await benchTrace.snapshotOsMetrics("vault:start").catch(() => {});
    }
    const rep = mountRepCounter++;
    benchTrace.beginWindow({ tier: "vault", phase: "open-cold", rep });
    try {
      benchTrace.mark("mount-start");
      const seq = getGraphFrameSeq();
      await h.openViewTab("graph", "Graph");
      benchTrace.mark("openViewTab done");
      await nextGraphFrame(30_000, seq);
      benchTrace.mark("first sim frame rx");
      const handle = graphBenchHandle();
      if (!handle) {
        throw new Error("graph engine handle not registered after open");
      }
      benchTrace.mark("handle registered");
      await frame();
      benchTrace.mark("first paint frame");
      return handle;
    } finally {
      await benchTrace.endWindow();
    }
  },

  unmount: async () => {
    resetGraphBenchState();
    // Deliberate exception to the single-owner rule for workspace persistence:
    // a benchmark teardown must leave a deterministic snapshot immediately,
    // not one queued 1000 ms behind a debounce that the next tier would race.
    // Bench-only code path.
    const endpoints = benchmarkEndpoints?.();
    if (!endpoints) return;
    const snapshot = await endpoints.queries
      .get_workspace_snapshot()
      .then(expectSuccess);
    await endpoints.queries
      .save_workspace_state({
        snapshot,
      })
      .then(expectSuccess);
  },

  tiers: [
    {
      // The real vault is the fixture — deterministic per vault state; the
      // tier id + machine (below) identify the scale in the report.
      id: "vault",
      build: async () => ({}),
    },
  ],

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      note: "worker boot + snapshot reload + first painted frame",
    },

    // Pan = mousedown on empty space (off-canvas → clamped, padded corner
    // misses the graph), dragging toward center. Main-thread only.
    {
      id: "pan",
      reset: (ctx) => {
        ctx.leaf?.refit?.();
      },
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const rect = leaf.canvas.getBoundingClientRect();
        const x0 = rect.left + leaf.canvas.clientWidth + 50;
        const y0 = rect.top + leaf.canvas.clientHeight / 2;
        const x1 = rect.left + leaf.canvas.clientWidth / 2;
        const y1 = rect.top + leaf.canvas.clientHeight / 2;
        dispatchMouse(leaf.canvas, "mousedown", x0, y0);
        dispatchMouse(leaf.canvas, "mousemove", x1, y1);
        dispatchMouse(leaf.canvas, "mouseup", x1, y1);
      },
      note: "camera pan + vault-wide re-raster",
    },

    // Wheel zoom about the canvas center. Main-thread only.
    {
      id: "zoom",
      reset: (ctx) => {
        ctx.leaf?.refit?.();
      },
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const rect = leaf.canvas.getBoundingClientRect();
        const cx = rect.left + leaf.canvas.clientWidth / 2;
        const cy = rect.top + leaf.canvas.clientHeight / 2;
        leaf.canvas.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -120,
            deltaMode: 0,
            clientX: cx,
            clientY: cy,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      note: "wheel zoom + vault-wide re-raster",
    },

    // Node drag: GPU-pick node at its projected position, move +60px
    // (worker pin → alpha restart), release. Async: settles on the next
    // sim frame (worker round-trip included).
    {
      id: "drag",
      reset: (ctx) => {
        ctx.leaf?.refit?.();
      },
      run: async (ctx) => {
        const leaf = ctx.leaf!;
        const f = leaf.frame();
        if (!f || f.nodeCount === 0) return;
        const v = leaf.view();
        const W = leaf.canvas.clientWidth || 800;
        const H = leaf.canvas.clientHeight || 600;

        const { targetSx, targetSy } = findTargetNode(
          f.positions,
          f.nodeCount,
          v,
          W,
          H,
        );
        const rect = leaf.canvas.getBoundingClientRect();
        const cx = rect.left + targetSx;
        const cy = rect.top + targetSy;

        leaf.pickNode?.(targetSx, targetSy);

        const seq = getGraphFrameSeq();
        dispatchMouse(leaf.canvas, "mousedown", cx, cy);
        dispatchMouse(leaf.canvas, "mousemove", cx + 60, cy + 10);
        dispatchMouse(leaf.canvas, "mouseup", cx + 60, cy + 10);

        await nextGraphFrame(30_000, seq);
      },
      note: "GPU pick + worker pin round-trip",
    },

    // Force-sim convergence after the drag's alpha restart — the time the
    // graph takes to stop "boiling" at 25k.
    {
      id: "layout-settle",
      kind: "point",
      reps: 1,
      run: async (ctx) => {
        await waitForAlpha(ctx.leaf!, SETTLE_ALPHA, 60_000);
      },
    },
  ],
};
