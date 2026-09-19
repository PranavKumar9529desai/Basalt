/**
 * Canvas benchmark spec (ADR-053) — drives the live scene through its real
 * verbs on a tier-scaled JSON Canvas fixture (the load path is
 * `open_canvas` IPC → mapToXYFlow → loaded gate → fitView, exactly what a
 * user opening a `.canvas` file feels):
 *   - open-cold: fixture open + parse + map + first painted frame (per rep
 *     the kernel remounts, so every rep is a cold open of a fresh file);
 *   - install: structural commit + save-now (serialize + IPC dispatch are
 *     inside the commit, so the honest save cost is measured);
 *   - drag: onNodesChange position change → smart-guideline snap scan
 *     (O(nodes)) + full ReactFlow re-render;
 *   - pan/zoom: viewport camera change → full re-raster.
 *
 * ReactFlow has no virtualization — the re-render cost at the large tier is
 * the finding. Tiers: 200 cards (typical) / 2000 cards (pathological;
 * bigger canvases are rare in the wild, so 25k-card tiers would be noise).
 */
import type { SurfaceSpec } from "@workspace/benchmarks";
import { mapToXYFlow, type CanvasXYNode } from "./mapper";
import type { CanvasScene } from "./scene";
import { getActiveCanvas } from "./commands";

export interface CanvasFixture {
  size: number;
}

const nextPaint = (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => resolve());
  return promise;
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** JSON Canvas doc (text cards on a 50-col grid) sized to the tier. */
export function makeCanvasDoc(size: number): {
  nodes: Array<{
    id: string;
    type: "text";
    x: number;
    y: number;
    width: number;
    height: number;
    text: string;
  }>;
  edges: never[];
} {
  const nodes = Array.from({ length: size }, (_, i) => ({
    id: `n${i}`,
    type: "text" as const,
    x: (i % 50) * 300,
    y: Math.floor(i / 50) * 180,
    width: 250,
    height: 140,
    text: "",
  }));
  return { nodes, edges: [] };
}

export const canvasBenchSpec: SurfaceSpec<CanvasScene, CanvasFixture> = {
  // Dev smoke: 2 reps keeps iterating fast (prod bench keeps the full 8).
  reps: import.meta.env.DEV ? 2 : undefined,
  mount: async (h, fixture) => {
    const content = JSON.stringify(makeCanvasDoc(fixture.size));
    await h.openFixtureTab(`bench-canvas-${fixture.size}.canvas`, content);
    // small open-cold ≈2.5s p95; the 2000-node tier is ~10× the payload, so
    // scale the load window with size instead of a fixed 15s.
    const deadline = performance.now() + Math.max(15_000, fixture.size * 25);
    while (performance.now() < deadline) {
      const c = getActiveCanvas();
      if (c && c.scene.nodes.length === fixture.size) {
        await nextPaint();
        return c.scene;
      }
      await sleep(50);
    }
    throw new Error("canvas scene did not load in time");
  },

  unmount: async () => {
    // Kernel closes the fixture tab and deletes the file; no graph-style
    // persisted state to reset.
  },

  tiers: [
    { id: "small-200", build: async () => ({ size: 200 }) },
    // The pathological 2000-card tier costs ~45s/rep in a dev bundle
    // (unminified React + StrictMode, ~22ms/card — ReactFlow has no
    // virtualization), which makes `dev:bench:canvas` unusable for
    // iteration. Run it only in the representative prod bench bin
    // (`bun run build:bench`); see docs/performance-baseline.md.
    ...(import.meta.env.DEV
      ? []
      : [{ id: "large-2000", build: async () => ({ size: 2000 }) }]),
  ],

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      note: "open_canvas parse + mapToXYFlow + fitView",
    },
    {
      id: "install",
      // Every rep must measure the same addNodes work: restore the loaded
      // fixture baseline (in-memory, NO save) before each rep so rep N+1
      // starts from the same 200/2000-node scene as rep 0. Without this the
      // scene accumulates fixture.size nodes per rep (→ 5.2k-node tail reps
      // folding into one row) and stale React state reads could reuse ids
      // ("install-<n> is not unique").
      reset: (ctx) => {
        const xy = mapToXYFlow(makeCanvasDoc(ctx.fixture.size));
        ctx.leaf!.resetNodes(xy.nodes, xy.edges);
      },
      run: (ctx) => {
        const scene = ctx.leaf!;
        const base = scene.nodes.length; // post-reset: exactly fixture.size
        const nodes: CanvasXYNode[] = Array.from(
          { length: ctx.fixture.size },
          (_, i) => ({
            id: `install-${base + i}`,
            type: "canvasText",
            position: { x: (i % 50) * 320 + 10, y: Math.floor(i / 50) * 190 + 10 },
            // Explicit dims like the fixture nodes (nodeKinds TEXT_SIZE) — no
            // style means ReactFlow DOM-measures each node via ResizeObserver,
            // the loop error + pathological slow install reps (bench:canvas).
            style: { width: 250, height: 140 },
            data: { text: "" },
          }),
        );
        scene.addNodes(nodes);
        return nextPaint();
      },
      note: "addNodes + save-now serialize",
    },
    {
      id: "drag",
      run: (ctx) => {
        const scene = ctx.leaf!;
        const n = scene.nodes[0];
        if (n) {
          scene.onNodesChange([
            {
              type: "position",
              id: n.id,
              position: { x: n.position.x + 80, y: n.position.y + 40 },
              dragging: true,
            },
          ]);
        }
        return nextPaint();
      },
      note: "onNodesChange position + snap scan",
    },
    {
      id: "pan-zoom",
      run: (ctx) => {
        const scene = ctx.leaf!;
        const vp = scene.reactFlowInstance.getViewport();
        scene.reactFlowInstance.setViewport({
          x: vp.x - 40,
          y: vp.y - 30,
          zoom: vp.zoom * 1.3,
        });
        return nextPaint();
      },
      note: "viewport pan + zoom re-raster",
    },
  ],
};