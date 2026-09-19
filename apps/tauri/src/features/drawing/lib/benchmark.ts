/**
 * Drawing benchmark spec (ADR-053) — drives the live Excalidraw canvas via
 * its imperative API on a tier-scaled `.excalidraw` scene fixture (the
 * exact load path a user opening a drawing feels: read_drawing IPC →
 * JSON.parse → Excalidraw bootstrap):
 *   - open-cold: fixture open + parse + Excalidraw bootstrap + api ready +
 *     first painted frame (per rep the kernel remounts → real cold open);
 *   - install: updateScene element commit → debounced save serialize;
 *   - pan / zoom: updateScene appState camera change → full canvas re-raster.
 *
 * Tiers: 200 elements (typical) / 2000 (pathological; real drawings rarely
 * exceed low hundreds, so a 25k-element tier would be synthetic noise).
 */
import type { SurfaceSpec } from "@workspace/benchmarks";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { getActiveDrawing } from "./activeDrawing";
import { CANVAS_BG } from "./scene";

export interface DrawingFixture {
  size: number;
}

export interface DrawingBenchLeaf {
  api: ExcalidrawImperativeAPI;
  size: number;
}

const nextPaint = (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => resolve());
  return promise;
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Rectangle element (cheap to construct, renders everywhere in Excalidraw). */
function rect(i: number, x: number, y: number): ExcalidrawElement {
  return {
    id: `e${i}`,
    type: "rectangle",
    x,
    y,
    width: 100,
    height: 80,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "hachure",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: i + 1,
    version: 1,
    versionNonce: 0,
    isDeleted: false,
    boundElements: null,
    updated: 0,
    link: null,
    locked: false,
  } as unknown as ExcalidrawElement;
}

/** Excalidraw scene JSON on a 40×~ grid — matches makeEmptySceneJson's shape. */
export function makeDrawingScene(size: number): string {
  const elements = Array.from({ length: size }, (_, i) =>
    rect(i, (i % 40) * 130, Math.floor(i / 40) * 110),
  );
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "basalt",
    elements,
    appState: {
      viewBackgroundColor: CANVAS_BG,
      gridSize: 20,
    },
    files: {},
  });
}

export const drawingBenchSpec: SurfaceSpec<DrawingBenchLeaf, DrawingFixture> = {
  // Excalidraw cold-mount is the heaviest mount in the suite (200-element
  // normalize + hachure raster per rep); dev iteration waits a long time for
  // the first on-disk phase row. 2 reps keeps dev runs fast; prod keeps 8.
  reps: import.meta.env.DEV ? 2 : undefined,
  mount: async (h, fixture) => {
    await h.openFixtureTab(
      `bench-drawing-${fixture.size}.excalidraw`,
      makeDrawingScene(fixture.size),
    );
    // small open-cold ≈1-2s; the 2000-element tier is ~10× the payload —
    // Excalidraw bootstrap normalizes each element — so scale the window.
    const deadline = performance.now() + Math.max(15_000, fixture.size * 25);
    while (performance.now() < deadline) {
      const api = getActiveDrawing();
      if (api && api.getSceneElements().length >= fixture.size) {
        await nextPaint();
        return { api, size: fixture.size };
      }
      await sleep(50);
    }
    throw new Error("drawing api did not come up in time");
  },

  unmount: async () => {
    // Kernel closes the fixture tab and deletes the file; drawings persist
    // camera state in the scene file itself, which is deleted with it.
  },

  tiers: [
    { id: "small-200", build: async () => ({ size: 200 }) },
    // 2000 elements is pathological and slow to bootstrap in dev; run it in
    // the representative prod bench bin only (`bun run build:bench`).
    ...(import.meta.env.DEV
      ? []
      : [{ id: "large-2000", build: async () => ({ size: 2000 }) }]),
  ],

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      note: "read_drawing parse + Excalidraw bootstrap + first paint",
    },
    {
      id: "install",
      // Every rep must add to the same baseline: restore the fixture
      // elements so rep N+1 measures the same updateScene work as rep 0
      // (without this the scene grows 200 → 4200 elements across reps and
      // one row folds wildly heterogeneous samples).
      reset: (ctx) => {
        const leaf = ctx.leaf!;
        leaf.api.updateScene({
          elements: Array.from(
            { length: leaf.size },
            (_, i) => rect(i, (i % 40) * 130, Math.floor(i / 40) * 110),
          ) as unknown as readonly ExcalidrawElement[],
        });
      },
      run: (ctx) => {
        const leaf = ctx.leaf!;
        // updateScene REPLACES the element list — merge existing + batch so
        // install measures "add to the loaded scene", not a full swap.
        const existing = leaf.api.getSceneElements();
        const additional = Array.from(
          { length: leaf.size },
          (_, i) =>
            rect(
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
        return nextPaint();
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
        return nextPaint();
      },
      note: "appState scroll camera re-raster",
    },
    {
      id: "zoom",
      run: (ctx) => {
        const leaf = ctx.leaf!;
        const app = leaf.api.getAppState();
        // zoom.value is a branded type — scale, then re-brand the whole
        // zoom object (casting only the number would lose the structure).
        leaf.api.updateScene({
          appState: {
            zoom: {
              ...app.zoom,
              value: (app.zoom.value * 1.3) as unknown as typeof app.zoom.value,
            },
          },
        });
        return nextPaint();
      },
      note: "appState zoom camera re-raster",
    },
  ],
};