/**
 * Drawing benchmark spec (ADR-045) — drives the live Excalidraw view on a
 * tier-scaled `.excalidraw.md` fixture (`read_drawing` IPC -> JSON.parse ->
 * Excalidraw bootstrap -> first paint).
 *
 * Uses `benchTrace` for end-to-end Rust/IPC/Browser/OS attribution and writes
 * `drawing-trace.md` after the run finishes.
 */
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { benchTrace } from "@workspace/benchmarks/openTrace";
import type { SurfaceSpec, TierDef } from "@workspace/benchmarks/spec";
import { frame } from "@workspace/ui/components/benchmarkTiming";
import {
  beginDrawingMountScope,
  endDrawingMountScope,
  setDrawingBenchActiveProbe,
  setDrawingSpanRecorder,
  waitForDrawingReady,
} from "./benchHook";

type ExcalidrawElement = ReturnType<
  ExcalidrawImperativeAPI["getSceneElements"]
>[number];

export interface DrawingFixture {
  id: string;
  size: number;
  name: string;
  path?: string;
}

export interface DrawingBenchLeaf {
  api: ExcalidrawImperativeAPI;
  size: number;
}

let repCounter = 0;
let activeTierId: string | null = null;
let activeColdOpenWarmup: number | undefined;
const sampledTiers = new Set<string>();

/**
 * The trace is enabled at the first drawing mount and disabled by the host at
 * run end. Pairing it with this latch keeps the idle-seeding probe scoped to a
 * drawing suite run instead of any future surface that reuses the singleton.
 */
let drawingRunActive = false;
setDrawingBenchActiveProbe(() => {
  const enabled = benchTrace.isEnabled();
  if (!enabled) drawingRunActive = false;
  return enabled && drawingRunActive;
});

function stressTiersEnabled(): boolean {
  const flag = (globalThis as Record<string, unknown>)
    .BASALT_DRAWING_BENCH_STRESS;
  return (
    flag === true ||
    flag === "1" ||
    import.meta.env.VITE_DRAWING_BENCH_STRESS === "1"
  );
}

export function makeDrawingTiers(
  stress = stressTiersEnabled(),
): TierDef<DrawingFixture>[] {
  const sizes = stress ? [50, 200, 500, 1000, 2000] : [50, 200, 500];
  return sizes.map((size) => ({
    id: `${size}-elements`,
    build: async () => {
      activeColdOpenWarmup = size >= 500 ? 1 : undefined;
      return {
        id: `${size}-elements`,
        size,
        name: `bench-drawing-${size}.excalidraw.md`,
      };
    },
  }));
}

function makeMixedElement(i: number, x: number, y: number) {
  const kind = i % 5;
  const type =
    kind === 0
      ? "rectangle"
      : kind === 1
        ? "ellipse"
        : kind === 2
          ? "diamond"
          : kind === 3
            ? "text"
            : "arrow";
  return {
    id: `el-${i}`,
    type,
    x,
    y,
    width: 100,
    height: 80,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: i + 1,
    version: 1,
    versionNonce: i + 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    ...(type === "arrow"
      ? {
          points: [
            [0, 0],
            [80, 40],
          ],
          startBinding: null,
          endBinding: null,
          startArrowhead: null,
          endArrowhead: "arrow",
        }
      : {}),
    ...(type === "text"
      ? {
          text: `Label ${i}`,
          fontSize: 16,
          fontFamily: 1,
          textAlign: "left",
          verticalAlign: "top",
          baseline: 14,
          containerId: null,
          originalText: `Label ${i}`,
          lineHeight: 1.25,
        }
      : {}),
  };
}

/** Excalidraw scene wrapped in obsidian-excalidraw markdown (`## Drawing`). */
export function makeDrawingScene(size: number): string {
  const elements = Array.from({ length: size }, (_, i) =>
    makeMixedElement(i, (i % 40) * 130, Math.floor(i / 40) * 110),
  );
  const json = JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "https://excalidraw.com",
    elements,
    appState: { viewBackgroundColor: "#ffffff" },
    files: {},
  });
  return `---
excalidraw-plugin: parsed
tags: [excalidraw]
---

# Excalidraw Data

## Drawing
\`\`\`json
${json}
\`\`\`
%%`;
}

export const drawingBenchSpec: SurfaceSpec<DrawingBenchLeaf, DrawingFixture> = {
  mount: async (h, fixture) => {
    drawingRunActive = true;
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
      fixture.path = await h.writeFixtureFile(
        fixture.name,
        makeDrawingScene(fixture.size),
      );
    }

    const rep = repCounter++;
    const timeoutMs = Math.max(15_000, fixture.size * 20);
    const scope = beginDrawingMountScope(fixture.path);
    const readyPromise = waitForDrawingReady(fixture.size, timeoutMs, scope);

    setDrawingSpanRecorder((label, fn) => benchTrace.span(label, fn));
    benchTrace.beginWindow({
      tier: fixture.id,
      phase: "open-cold",
      rep,
    });

    try {
      await h.openStored(fixture.path, {
        viewType: "drawing",
        title: fixture.name,
      });
      const api = await readyPromise;
      await frame();
      benchTrace.mark("first-paint");
      return { api: api as ExcalidrawImperativeAPI, size: fixture.size };
    } catch (err) {
      endDrawingMountScope();
      throw err;
    } finally {
      setDrawingSpanRecorder(null);
      await benchTrace.endWindow({
        elements: fixture.size,
        moduleState: rep === 0 ? "cold" : "warm",
      });
    }
  },

  unmount: async (leaf) => {
    try {
      leaf.api.resetScene();
    } finally {
      endDrawingMountScope();
      await frame();
    }
    // Tier-end OS metrics are captured on next tier start or run-end.
  },

  tiers: makeDrawingTiers(),

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      // 1 warmup + 3 measured on 500+ keeps combined runs fast while still
      // exercising cold bootstrap separately from warm hydration.
      get warmup() {
        return activeColdOpenWarmup;
      },
      reps: 3,
      note: "read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint",
    },
    {
      id: "install",
      reset: (ctx) => {
        const leaf = ctx.leaf!;
        leaf.api.updateScene({
          elements: Array.from({ length: leaf.size }, (_, i) =>
            makeMixedElement(i, (i % 40) * 130, Math.floor(i / 40) * 110),
          ) as unknown as readonly ExcalidrawElement[],
        });
      },
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const existing = leaf.api.getSceneElements();
        const additional = Array.from({ length: leaf.size }, (_, i) =>
          makeMixedElement(
            existing.length + i,
            (i % 40) * 130 + 6000,
            Math.floor(i / 40) * 110 + 3000,
          ),
        );
        leaf.api.updateScene({
          elements: [
            ...existing,
            ...additional,
          ] as unknown as readonly ExcalidrawElement[],
        });
      },
      note: "updateScene install + debounced save serialize",
    },
    {
      id: "pan",
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const app = leaf.api.getAppState();
        leaf.api.updateScene({
          appState: {
            scrollX: app.scrollX + 40,
            scrollY: app.scrollY + 30,
          },
        });
      },
      note: "appState scroll camera re-raster",
    },
    {
      id: "zoom",
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const app = leaf.api.getAppState();
        leaf.api.updateScene({
          appState: {
            zoom: {
              ...app.zoom,
              value: (app.zoom.value * 1.3) as unknown as typeof app.zoom.value,
            },
          },
        });
      },
      note: "appState zoom camera re-raster",
    },
  ],
};
