/**
 * Canvas benchmark spec (ADR-045) — drives the live native scene through its
 * real store/camera verbs on a tier-scaled JSON Canvas fixture
 * (`open_canvas` IPC -> JSON.parse -> CanvasSceneStore load -> fitView ->
 * first paint).
 */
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
import { getActiveCanvas, type CanvasCommandHandle } from "./commands";
import { createTextNode } from "./nodeKinds";
import type { CanvasDocument } from "../types";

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

export function cardPosition(i: number): { x: number; y: number } {
  return { x: (i % 50) * 300, y: Math.floor(i / 50) * 180 };
}

/** JSON Canvas doc (markdown cards + edges on a 50-col grid) sized to the tier. */
export function makeCanvasDoc(size: number): CanvasDocument {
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

/** Return the dragged card to its deterministic slot. */
export function dragResetCard(
  handle: CanvasCommandHandle,
  nodeId: string,
): void {
  handle.scene.updateNode(nodeId, cardPosition(0));
}

const openCold: MountPhase = {
  kind: "mount",
  id: "open-cold",
  note: "open_canvas IPC + JSON.parse + CanvasSceneStore load + fitView + first paint",
  get warmup() {
    return activeColdOpenWarmup;
  },
  get reps() {
    return activeColdOpenReps;
  },
};

export const canvasBenchSpec: SurfaceSpec<CanvasCommandHandle, CanvasFixture> = {
  mount: async (h, fixture) => {
    if (!benchTrace.isEnabled() || benchTrace.getWindows().length === 0) {
      sampledTiers.clear();
      repCounter = 0;
      activeTierId = null;
      if (!benchTrace.isEnabled()) await benchTrace.setEnabled(true);
    }
    if (!sampledTiers.has(fixture.id)) {
      if (activeTierId) {
        await benchTrace
          .snapshotOsMetrics(`${activeTierId}:end`)
          .catch(() => undefined);
      }
      activeTierId = fixture.id;
      sampledTiers.add(fixture.id);
      await benchTrace
        .snapshotOsMetrics(`${fixture.id}:start`)
        .catch(() => undefined);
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
      const handle = getActiveCanvas();
      if (!handle || handle.scene.nodes.size < fixture.size) {
        throw new Error("canvas scene missing active handle after ready");
      }
      return handle;
    } finally {
      setCanvasSpanRecorder(null);
      setCanvasStageMarker(null);
      await benchTrace.endWindow({ nodes: fixture.size });
    }
  },

  unmount: async (leaf) => {
    leaf.resetScene?.({ nodes: [], edges: [] });
    await drainCanvasFrames();
  },

  tiers: canvasTierSizes().map(canvasTier),

  phases: [
    openCold,
    {
      id: "install",
      reset: (ctx) => {
        ctx.leaf!.resetScene?.(makeCanvasDoc(ctx.fixture.size));
      },
      run: (ctx) => {
        const store = ctx.leaf!.scene;
        const base = store.nodes.size;
        store.batch(() => {
          for (let i = 0; i < ctx.fixture.size; i += 1) {
            const x = (i % 50) * 320 + 10;
            const y = Math.floor(i / 50) * 190 + 10;
            store.addNode(
              createTextNode(
                `install-${base + i}`,
                x,
                y,
                "",
              ),
            );
          }
        });
      },
      note: "store.batch addNode commit",
    },
    {
      id: "drag",
      reset: (ctx) => {
        const node = ctx.leaf!.scene.nodes.values().next().value;
        if (node) dragResetCard(ctx.leaf!, node.id);
      },
      run: (ctx) => {
        const store = ctx.leaf!.scene;
        const node = store.nodes.values().next().value;
        if (!node) return;
        const pos = cardPosition(0);
        store.updateNode(node.id, {
          x: pos.x + 80,
          y: pos.y + 40,
        });
      },
      note: "updateNode position + dirty flush",
    },
    {
      id: "pan-zoom",
      run: (ctx) => {
        const camera = ctx.leaf!.camera;
        camera.setViewport(
          camera.x - 40,
          camera.y - 30,
          camera.zoom + Math.log2(1.3),
          true,
        );
      },
      note: "viewport pan + zoom re-raster",
    },
  ],
};
