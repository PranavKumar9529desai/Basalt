/**
 * Graph view benchmark spec (ADR-053) — the live vault note-link graph on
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
import { invoke } from "@tauri-apps/api/core";
import type { SurfaceSpec } from "@workspace/benchmarks";
import { toScreen } from "./geometry";
import {
  graphBenchHandle,
  nextGraphFrame,
  type GraphBenchHandle,
} from "./benchState";

const SETTLE_ALPHA = 0.03;

const nextPaint = (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => resolve());
  return promise;
};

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
    const f = leaf.frame();
    if (f && f.alpha <= target) return;
    if (performance.now() >= deadline) {
      throw new Error(`graph frame timeout after ${timeoutMs}ms`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
}

export const graphBenchSpec: SurfaceSpec<GraphBenchHandle, unknown> = {
  /**
   * Cold open: open the view tab (kernel tracks it for teardown), wait for
   * the worker's first sim frame (wasm boot + snapshot decode + rebuild +
   * first tick), then the handle, then one paint.
   */
  mount: async (h) => {
    await h.openViewTab("graph", "Graph");
    await nextGraphFrame(30_000);
    const handle = graphBenchHandle();
    if (!handle) {
      throw new Error("graph engine handle not registered after open");
    }
    await nextPaint();
    return handle;
  },

  unmount: async () => {
    // Camera/controls persist under graphState:view://graph — reset so the
    // next open measures a default-fitted camera, not a panned one.
    await invoke("set_workspace_key", {
      key: "graphState:view://graph",
      value: null,
    });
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
        return nextPaint();
      },
      note: "camera pan + 25k re-raster",
    },

    // Wheel zoom about the canvas center. Main-thread only.
    {
      id: "zoom",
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
        return nextPaint();
      },
      note: "wheel zoom + 25k re-raster",
    },

    // Node drag: GPU-pick node 0 at its projected position, move +60px
    // (worker pin → alpha restart), release. Async: settles on the next
    // sim frame (worker round-trip included).
    {
      id: "drag",
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const f = leaf.frame();
        if (!f || f.nodeCount === 0) return nextPaint();
        const v = leaf.view();
        const [sx, sy] = toScreen(f.positions[0], f.positions[1], v);
        const rect = leaf.canvas.getBoundingClientRect();
        const cx = rect.left + sx;
        const cy = rect.top + sy;
        dispatchMouse(leaf.canvas, "mousedown", cx, cy);
        dispatchMouse(leaf.canvas, "mousemove", cx + 60, cy + 10);
        dispatchMouse(leaf.canvas, "mouseup", cx + 60, cy + 10);
        return nextGraphFrame(30_000).then(() => nextPaint());
      },
      note: "GPU pick + worker pin round-trip",
    },

    // Force-sim convergence after the drag's alpha restart — the time the
    // graph takes to stop "boiling" at 25k.
    {
      id: "layout-settle",
      run: async (ctx) => {
        await waitForAlpha(ctx.leaf!, SETTLE_ALPHA, 60_000);
      },
    },
  ],
};