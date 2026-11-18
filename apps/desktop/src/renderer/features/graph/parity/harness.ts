//! Dev-only parity harness page.
//!
//! Loaded by `parity.html` on the Vite dev server. The app shell does not
//! import it and the production build does not include it. It draws the frozen
//! fixture with the shipped WebGL renderer and the feature's Canvas2D label
//! overlay, then exposes a readiness flag and metadata for the agent screenshot
//! scenario.

import {
  createGraphSceneRenderer,
  GraphRenderer,
  type GraphSceneRendererKind,
  type GraphTransform,
} from "@workspace/graph";
import { drawOverlayLabels, labelText } from "../lib/labels";
import type { LabelMotion } from "../types";
import {
  FIXTURE_BACKGROUND,
  FIXTURE_DPR,
  FIXTURE_EDGE_RGB,
  FIXTURE_HEIGHT,
  FIXTURE_LABEL_COLOR,
  FIXTURE_WIDTH,
  PARITY_FIXTURE_VERSION,
  parityFrame,
  parityView,
  type ParityFrame,
} from "./fixture";

interface ParityMeta {
  version: string;
  renderer: GraphSceneRendererKind;
  nodeCount: number;
  edgeCount: number;
  width: number;
  height: number;
  dpr: number;
  view: GraphTransform;
  background: string;
  labelColor: string;
  edgeColor: [number, number, number];
  /** Renderer hit-test at the fixture centre (node 0). */
  pick: number;
}

interface PixiSceneData {
  positions: Float32Array;
  sizes: Float32Array;
  colors: Float32Array;
  alphas: Float32Array;
  edges: Uint32Array;
  edgeCount: number;
  labels: string[];
}

interface PixiScene {
  resize(cssW: number, cssH: number, dpr: number): void;
  setView(transform: GraphTransform): void;
  setEdgeColor(color: [number, number, number]): void;
  setLabelColor(css: string): void;
  setNodeSizeMult(mult: number): void;
  setLineSizeMult(mult: number): void;
  setShowArrows(value: boolean): void;
  setData(data: PixiSceneData): void;
  render(): boolean;
  pickNode(cssX: number, cssY: number): number;
  dispose(): void;
}

declare global {
  interface Window {
    __parityReady?: boolean;
    __parityError?: string | null;
    __parityMeta?: ParityMeta;
  }
}

function mountCanvas(host: HTMLElement, className: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.className = className;
  host.append(canvas);
  return canvas;
}

function drawLabels(
  canvas: HTMLCanvasElement,
  frame: ParityFrame,
  view: GraphTransform,
): void {
  canvas.width = FIXTURE_WIDTH * FIXTURE_DPR;
  canvas.height = FIXTURE_HEIGHT * FIXTURE_DPR;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("parity harness: 2D context unavailable");
  ctx.setTransform(FIXTURE_DPR, 0, 0, FIXTURE_DPR, 0, 0);

  const motions = new Map<number, LabelMotion>();
  for (let i = 0; i < frame.paths.length; i++) {
    motions.set(i, { fade: 1, move: 0 });
  }
  drawOverlayLabels(ctx, {
    canvasW: FIXTURE_WIDTH,
    canvasH: FIXTURE_HEIGHT,
    positions: frame.positions,
    count: frame.paths.length,
    map: frame.paths.map((_, i) => i),
    hoverIndex: -1,
    neighbors: null,
    motions,
    project: (wx, wy) => [wx * view.scale + view.ox, wy * view.scale + view.oy],
    isTag: frame.isTag,
    paths: frame.paths,
    labelColor: FIXTURE_LABEL_COLOR,
    scale: view.scale,
    textFadeMult: 0,
    nodeSizeMult: 1,
    sizes: frame.sizes,
  });
}

async function run(): Promise<void> {
  const host = document.getElementById("parity-fixture");
  if (!host) throw new Error("parity harness: #parity-fixture missing");
  document.body.style.background = FIXTURE_BACKGROUND;
  host.style.width = `${FIXTURE_WIDTH}px`;
  host.style.height = `${FIXTURE_HEIGHT}px`;
  host.style.background = FIXTURE_BACKGROUND;
  host.dataset.parity = PARITY_FIXTURE_VERSION;

  const frame = parityFrame();
  const view = parityView();
  const kind: GraphSceneRendererKind =
    new URLSearchParams(window.location.search).get("renderer") === "pixi"
      ? "pixi"
      : "webgl";
  const glCanvas = mountCanvas(host, "parity-gl");
  let labelCanvas: HTMLCanvasElement | null = null;

  await document.fonts.ready;

  const renderer = await createGraphSceneRenderer(kind, glCanvas);
  renderer.resize(FIXTURE_WIDTH, FIXTURE_HEIGHT, FIXTURE_DPR);
  renderer.setView(view);
  renderer.setEdgeColor(FIXTURE_EDGE_RGB);

  if (kind === "pixi") {
    const pixi = renderer as unknown as PixiScene;
    pixi.setLabelColor(FIXTURE_LABEL_COLOR);
    pixi.setNodeSizeMult(1);
    pixi.setLineSizeMult(1);
    pixi.setShowArrows(false);
    pixi.setData({
      positions: frame.positions,
      sizes: frame.sizes,
      colors: frame.colors,
      alphas: frame.alphas,
      edges: frame.edges,
      edgeCount: frame.edgeCount,
      labels: frame.paths.map((path, i) => labelText(path, frame.isTag[i])),
    });
    let batches = 0;
    for (;;) {
      const pending = pixi.render();
      if (!pending) break;
      batches++;
      if (batches > 1000) {
        throw new Error("parity harness: PIXI scene did not finish building");
      }
    }
  } else {
    const webgl = renderer as GraphRenderer;
    webgl.setPositions(frame.positions);
    webgl.setSizes(frame.sizes);
    webgl.setColors(frame.colors);
    webgl.setNodeAlphas(frame.alphas);
    webgl.setFlags(frame.flags);
    webgl.setEdges(frame.edges, frame.edgeCount);
    webgl.setEdgeFlags(new Float32Array(frame.edgeCount));
    webgl.setEdgeFolders(frame.edgeFolders);
    webgl.setArrows(new Float32Array(0));
    webgl.setShowEdges(true);
    webgl.setShowArrows(false);
    webgl.setHasHover(false);
    webgl.setNodeSizeMult(1);
    webgl.setLineSizeMult(1);
    webgl.render();

    labelCanvas = mountCanvas(host, "parity-labels");
    drawLabels(labelCanvas, frame, view);
  }

  const pick = renderer.pickNode(FIXTURE_WIDTH / 2, FIXTURE_HEIGHT / 2);

  window.__parityMeta = {
    version: PARITY_FIXTURE_VERSION,
    renderer: kind,
    nodeCount: frame.paths.length,
    edgeCount: frame.edgeCount,
    width: FIXTURE_WIDTH,
    height: FIXTURE_HEIGHT,
    dpr: FIXTURE_DPR,
    view,
    background: FIXTURE_BACKGROUND,
    labelColor: FIXTURE_LABEL_COLOR,
    edgeColor: FIXTURE_EDGE_RGB,
    pick,
  };
}

function nextFrames(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  return promise;
}

run()
  .then(nextFrames)
  .then(() => {
    window.__parityReady = true;
  })
  .catch((error: unknown) => {
    window.__parityError =
      error instanceof Error ? error.message : String(error);
    window.__parityReady = true;
  });
