/**
 * Canvas benchmark spec (ADR-045) — drives the live scene through its real
 * verbs on a tier-scaled JSON Canvas fixture (`open_canvas` IPC -> JSON.parse
 * -> mapToXYFlow -> ReactFlow mount -> fitView -> first paint).
 *
 * Uses `benchTrace` for end-to-end Rust/IPC/Browser/OS attribution and writes
 * `canvas-trace.md` after the run finishes.
 */
import { benchTrace, frame, type SurfaceSpec } from "@workspace/benchmarks";
import { setCanvasSpanRecorder, waitForCanvasReady } from "./benchHook";
import { mapToXYFlow, type CanvasXYNode } from "./mapper";
import type { CanvasScene } from "./scene";
import { getActiveCanvas } from "./commands";

export interface CanvasFixture {
  id: string;
  size: number;
  name: string;
  path?: string;
}

let repCounter = 0;
let activeTierId: string | null = null;
const sampledTiers = new Set<string>();

/** JSON Canvas doc (markdown cards + edges on a 50-col grid) sized to the tier. */
function makeCanvasDoc(size: number) {
  const nodes = Array.from({ length: size }, (_, i) => ({
    id: `n${i}`,
    type: "text" as const,
    x: (i % 50) * 300,
    y: Math.floor(i / 50) * 180,
    width: 250,
    height: 140,
    text:
      i % 4 === 0
        ? `### Card ${i}\n\n- [[Note ${i}]] #bench`
        : `Card ${i} summary`,
  }));
  const edges = Array.from({ length: Math.floor(size / 2) }, (_, i) => ({
    id: `e${i}`,
    fromNode: `n${i * 2}`,
    toNode: `n${i * 2 + 1}`,
    fromSide: "right" as const,
    toSide: "left" as const,
  }));
  return { nodes, edges };
}

export const canvasBenchSpec: SurfaceSpec<CanvasScene, CanvasFixture> = {
  mount: async (h, fixture) => {
    if (!benchTrace.isEnabled()) {
      sampledTiers.clear();
      repCounter = 0;
      await benchTrace.setEnabled(true);
    }
    if (!sampledTiers.has(fixture.id)) {
      if (activeTierId) {
        await benchTrace.snapshotOsMetrics(`${activeTierId}:end`).catch(() => {});
      }
      activeTierId = fixture.id;
      sampledTiers.add(fixture.id);
      await benchTrace.snapshotOsMetrics(`${fixture.id}:start`).catch(() => {});
    }
    if (!fixture.path) {
      const content = JSON.stringify(makeCanvasDoc(fixture.size));
      fixture.path = await h.writeFixtureFile(fixture.name, content);
    }

    const rep = repCounter++;
    const timeoutMs = Math.max(15_000, fixture.size * 20);
    const readyPromise = waitForCanvasReady(
      fixture.path,
      fixture.size,
      timeoutMs,
    );

    setCanvasSpanRecorder((label, fn) => benchTrace.span(label, fn));
    benchTrace.beginWindow({
      tier: fixture.id,
      phase: "open-cold",
      rep,
    });

    try {
      await h.openStored(fixture.path, {
        viewType: "canvas",
        title: fixture.name,
      });
      await readyPromise;
      await frame();
      benchTrace.mark("first-paint");
      const c = getActiveCanvas();
      if (!c || c.scene.nodes.length < fixture.size) {
        throw new Error("canvas scene missing active handle after ready");
      }
      return c.scene;
    } finally {
      setCanvasSpanRecorder(null);
      await benchTrace.endWindow({ nodes: fixture.size });
    }
  },

  unmount: async () => {
    if (activeTierId) {
      await benchTrace.snapshotOsMetrics(`${activeTierId}:end`).catch(() => {});
    }
  },

  tiers: [
    {
      id: "50-cards",
      build: async () => ({
        id: "50-cards",
        size: 50,
        name: "bench-canvas-50.canvas",
      }),
    },
    {
      id: "200-cards",
      build: async () => ({
        id: "200-cards",
        size: 200,
        name: "bench-canvas-200.canvas",
      }),
    },
    {
      id: "1000-cards",
      build: async () => ({
        id: "1000-cards",
        size: 1000,
        name: "bench-canvas-1000.canvas",
      }),
    },
    {
      id: "2000-cards",
      build: async () => ({
        id: "2000-cards",
        size: 2000,
        name: "bench-canvas-2000.canvas",
      }),
    },
  ],

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      note: "open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint",
    },
    {
      id: "install",
      reset: (ctx) => {
        const xy = mapToXYFlow(makeCanvasDoc(ctx.fixture.size));
        ctx.leaf!.resetNodes(xy.nodes, xy.edges);
      },
      run: (ctx) => {
        const scene = ctx.leaf!;
        const base = scene.nodes.length;
        const nodes: CanvasXYNode[] = Array.from(
          { length: ctx.fixture.size },
          (_, i) => ({
            id: `install-${base + i}`,
            type: "canvasText",
            position: {
              x: (i % 50) * 320 + 10,
              y: Math.floor(i / 50) * 190 + 10,
            },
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
