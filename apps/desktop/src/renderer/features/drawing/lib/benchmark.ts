/**
 * Drawing benchmark spec (ADR-045) — drives the live Excalidraw view on a
 * tier-scaled `.excalidraw.md` fixture (`read_drawing` IPC -> JSON.parse ->
 * Excalidraw bootstrap -> first paint).
 *
 * Uses `benchTrace` for end-to-end Rust/IPC/Browser/OS attribution and writes
 * `drawing-trace.md` after the run finishes.
 */
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { benchTrace, frame, type SurfaceSpec } from "@workspace/benchmarks";
import { setDrawingSpanRecorder, waitForDrawingReady } from "./benchHook";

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
const sampledTiers = new Set<string>();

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
function makeDrawingScene(size: number): string {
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

# Drawing

## Drawing
\`\`\`json
${json}
\`\`\`
%%`;
}

export const drawingBenchSpec: SurfaceSpec<DrawingBenchLeaf, DrawingFixture> = {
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
      fixture.path = await h.writeFixtureFile(
        fixture.name,
        makeDrawingScene(fixture.size),
      );
    }

    const rep = repCounter++;
    const timeoutMs = Math.max(15_000, fixture.size * 20);
    const readyPromise = waitForDrawingReady(fixture.size, timeoutMs);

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
      return { api, size: fixture.size };
    } finally {
      setDrawingSpanRecorder(null);
      await benchTrace.endWindow({
        elements: fixture.size,
        moduleState: rep === 0 ? "cold" : "warm",
      });
    }
  },

  unmount: async () => {
    if (activeTierId) {
      await benchTrace.snapshotOsMetrics(`${activeTierId}:end`).catch(() => {});
    }
  },

  tiers: [
    {
      id: "50-elements",
      build: async () => ({
        id: "50-elements",
        size: 50,
        name: "bench-drawing-50.excalidraw.md",
      }),
    },
    {
      id: "200-elements",
      build: async () => ({
        id: "200-elements",
        size: 200,
        name: "bench-drawing-200.excalidraw.md",
      }),
    },
    {
      id: "1000-elements",
      build: async () => ({
        id: "1000-elements",
        size: 1000,
        name: "bench-drawing-1000.excalidraw.md",
      }),
    },
  ],

  phases: [
    {
      kind: "mount",
      id: "open-cold",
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
