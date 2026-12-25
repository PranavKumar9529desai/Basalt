/**
 * Canvas benchmark spec (ADR-045) — drives the live scene through its real
 * verbs on a tier-scaled JSON Canvas fixture (`open_canvas` IPC -> JSON.parse
 * -> mapToXYFlow -> ReactFlow mount -> fitView -> first paint).
 *
 * Uses `benchTrace` for end-to-end Rust/IPC/Browser/OS attribution and writes
 * `canvas-trace.md` after the run finishes.
 */
import type { NodeChange } from "@xyflow/react";
import { benchTrace } from "@workspace/benchmarks/openTrace";
import type {
  MountPhase,
  SurfaceSpec,
  TierDef,
} from "@workspace/benchmarks/spec";
import { frame } from "@workspace/ui/components/benchmarkTiming";
import {
  drainCanvasFrames,
  setCanvasSpanRecorder,
  setCanvasStageMarker,
  waitForCanvasReady,
} from "./benchHook";
import { mapToXYFlow, type CanvasXYNode } from "./mapper";
import type { CanvasScene } from "./scene";
import { getActiveCanvas } from "./commands";

export interface CanvasFixture {
  id: string;
  size: number;
  name: string;
  path?: string;
}

export const CANVAS_DEFAULT_TIER_SIZES = [50, 200, 500, 1000];
export const CANVAS_STRESS_TIER_SIZE = 2000;
const HEAVY_TIER_MIN = 500;
const HEAVY_TIER_COLD_WARMUP = 1;
const HEAVY_TIER_COLD_REPS = 3;

let repCounter = 0;
let activeTierId: string | null = null;
let activeColdOpenWarmup: number | undefined;
let activeColdOpenReps: number | undefined;
const sampledTiers = new Set<string>();

/** Opt-in extreme fixture: env flag at build time or a URL query in dev. */
export function isCanvasStressTierEnabled(): boolean {
  if (import.meta.env.VITE_BENCH_CANVAS_STRESS === "1") return true;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("benchCanvasStress");
}

export function canvasTierSizes(
  stress = isCanvasStressTierEnabled(),
): number[] {
  return stress
    ? [...CANVAS_DEFAULT_TIER_SIZES, CANVAS_STRESS_TIER_SIZE]
    : [...CANVAS_DEFAULT_TIER_SIZES];
}

export function coldOpenWarmupForSize(size: number): number | undefined {
  return size >= HEAVY_TIER_MIN ? HEAVY_TIER_COLD_WARMUP : undefined;
}

export function coldOpenRepsForSize(size: number): number | undefined {
  return size >= HEAVY_TIER_MIN ? HEAVY_TIER_COLD_REPS : undefined;
}

function cardPosition(i: number) {
  return { x: (i % 50) * 300, y: Math.floor(i / 50) * 180 };
}

/** JSON Canvas doc (markdown cards + edges on a 50-col grid) sized to the tier. */
function makeCanvasDoc(size: number) {
  const nodes = Array.from({ length: size }, (_, i) => ({
    id: `n${i}`,
    type: "text" as const,
    ...cardPosition(i),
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

function canvasTier(size: number): TierDef<CanvasFixture> {
  const id = `${size}-cards`;
  return {
    id,
    build: () => {
      activeColdOpenWarmup = coldOpenWarmupForSize(size);
      activeColdOpenReps = coldOpenRepsForSize(size);
      return { id, size, name: `bench-canvas-${size}.canvas` };
    },
  };
}

/** Return the dragged card to its deterministic slot and end the gesture. */
export function dragResetChange(nodeId: string): NodeChange {
  return {
    type: "position",
    id: nodeId,
    position: cardPosition(0),
    dragging: false,
  };
}

const openCold: MountPhase = {
  kind: "mount",
  id: "open-cold",
  note: "open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint",
  // The kernel reads a phase's warmup and reps once per tier, after build()
  // has run, so both caps are per fixture instead of shared across tiers.
  get warmup() {
    return activeColdOpenWarmup;
  },
  get reps() {
    return activeColdOpenReps;
  },
};

export const canvasBenchSpec: SurfaceSpec<CanvasScene, CanvasFixture> = {
  mount: async (h, fixture) => {
    if (!benchTrace.isEnabled() || benchTrace.getWindows().length === 0) {
      sampledTiers.clear();
      repCounter = 0;
      activeTierId = null;
      if (!benchTrace.isEnabled()) await benchTrace.setEnabled(true);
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
    setCanvasStageMarker((label) => benchTrace.mark(label));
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
      setCanvasStageMarker(null);
      await benchTrace.endWindow({ nodes: fixture.size });
    }
  },

  unmount: async (leaf) => {
    // Tier-end OS metrics are captured on next tier start or run-end.
    // Clearing the live scene commits the empty node/edge arrays, which
    // destroys every card editor. Drain frames so the kernel closes the tab
    // only after that release, not while its DOM is still alive.
    leaf.resetNodes([], []);
    await drainCanvasFrames();
  },

  tiers: canvasTierSizes().map(canvasTier),

  phases: [
    openCold,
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
      reset: (ctx) => {
        const n = ctx.leaf!.nodes[0];
        if (n) ctx.leaf!.onNodesChange([dragResetChange(n.id)]);
      },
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
