/**
 * Canvas benchmark spec (ADR-045) — drives the live scene through its real
 * verbs on a tier-scaled JSON Canvas fixture (the load path is
 * `open_canvas` IPC → mapToXYFlow → loaded gate → fitView, exactly what a
 * user opening a `.canvas` file feels):
 *   - open-cold: fixture open + parse + map + first painted frame (per rep
 *     the kernel remounts, so every rep is a cold open of a fresh file);
 *   - install: structural commit of bulk nodes (measures batch insertion and
 *     react-flow reconciliation cost);
 *   - drag: onNodesChange position change → smart-guideline snap scan
 *     (O(nodes)) + full ReactFlow re-render;
 *   - pan/zoom: viewport camera change → full re-raster.
 *
 * The canvas virtualizes node bodies with IntersectionObserver, but retains
 * ReactFlow node shells and edges for stable geometry and hit testing. The
 * benchmark therefore still measures scene reconciliation as well as the
 * reduced editor/media DOM cost; its 2000-card tier previously pinned the
 * renderer for ~20s/rep and froze the dev suite (docs/performance-baseline.md).
 */
import { frame, type SurfaceSpec } from "@workspace/benchmarks";
import { mapToXYFlow, type CanvasXYNode } from "./mapper";
import type { CanvasScene } from "./scene";
import { getActiveCanvas } from "./commands";

export interface CanvasFixture {
  size: number;
}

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
  mount: async (h, fixture) => {
    const content = JSON.stringify(makeCanvasDoc(fixture.size));
    await h.openFixtureTab(`bench-canvas-${fixture.size}.canvas`, content);
    // Small open-cold is ≳2.5s p95 — scale the load deadline safely above it.
    const deadline = performance.now() + 15_000;
    while (performance.now() < deadline) {
      const c = getActiveCanvas();
      if (c && c.scene.nodes.length === fixture.size) {
        await frame();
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

  tiers: [{ id: "small-200", build: async () => ({ size: 200 }) }],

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
      // starts from the same 200-node scene as rep 0. Without this the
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
            position: {
              x: (i % 50) * 320 + 10,
              y: Math.floor(i / 50) * 190 + 10,
            },
            // Explicit dims like the fixture nodes (nodeKinds TEXT_SIZE) — no
            // style means ReactFlow DOM-measures each node via ResizeObserver,
            // the loop error + pathological slow install reps (bench:canvas).
            style: { width: 250, height: 140 },
            data: { text: "" },
          }),
        );
        scene.addNodes(nodes);
      },
      note: "addNodes batch commit",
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
      },
      note: "viewport pan + zoom re-raster",
    },
  ],
};
