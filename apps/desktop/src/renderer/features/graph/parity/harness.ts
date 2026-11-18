//! Dev-only parity harness page.
//!
//! Loaded by `parity.html` on the Vite dev server. The app shell does not
//! import it and the production build does not include it. It draws the frozen
//! fixture with the shipped WebGL renderer and the feature's Canvas2D label
//! overlay, then exposes a readiness flag and metadata for the agent screenshot
//! scenario.

import {
  GraphRenderer,
  PixiGraphRenderer,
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
  renderer: "webgl" | "pixi";
  nodeCount: number;
  edgeCount: number;
  width: number;
  height: number;
  dpr: number;
  view: GraphTransform;
  background: string;
  labelColor: string;
  edgeColor: [number, number, number];
}

declare global {
  interface Window {
    __parityReady?: boolean;
    __parityError?: string | null;
    __parityMeta?: ParityMeta;
    /** Composite the two canvases into one PNG data URL (headless browsers). */
    __parityCapture?: (scale?: number) => string;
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
  host.style.background = FIXTURE_BACKGROUND;

  const frame = parityFrame();
  const view = parityView();
  const kind =
    new URLSearchParams(window.location.search).get("renderer") === "pixi"
      ? "pixi"
      : "webgl";
  const glCanvas = mountCanvas(host, "parity-gl");
  let labelCanvas: HTMLCanvasElement | null = null;
  let renderScene: () => void;

  await document.fonts.ready;

  if (kind === "pixi") {
    const pixi = await PixiGraphRenderer.create(glCanvas);
    pixi.resize(FIXTURE_WIDTH, FIXTURE_HEIGHT, FIXTURE_DPR);
    pixi.setView(view);
    pixi.setEdgeColor(FIXTURE_EDGE_RGB);
    pixi.setLabelColor(FIXTURE_LABEL_COLOR);
    pixi.setNodeSizeMult(1);
    pixi.setLineSizeMult(1);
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
    renderScene = () => {
      pixi.render();
    };
  } else {
    const renderer = new GraphRenderer(glCanvas);
    renderer.resize(FIXTURE_WIDTH, FIXTURE_HEIGHT, FIXTURE_DPR);
    renderer.setEdgeColor(FIXTURE_EDGE_RGB);
    renderer.setPositions(frame.positions);
    renderer.setSizes(frame.sizes);
    renderer.setColors(frame.colors);
    renderer.setNodeAlphas(frame.alphas);
    renderer.setFlags(frame.flags);
    renderer.setEdges(frame.edges, frame.edgeCount);
    renderer.setEdgeFlags(new Float32Array(frame.edgeCount));
    renderer.setEdgeFolders(frame.edgeFolders);
    renderer.setArrows(new Float32Array(0));
    renderer.setShowEdges(true);
    renderer.setShowArrows(false);
    renderer.setHasHover(false);
    renderer.setNodeSizeMult(1);
    renderer.setLineSizeMult(1);
    renderer.setView(view);
    renderer.render();

    labelCanvas = mountCanvas(host, "parity-labels");
    drawLabels(labelCanvas, frame, view);
    renderScene = () => {
      renderer.render();
    };
  }

  window.__parityCapture = (scale = 1) => {
    const out = document.createElement("canvas");
    out.width = Math.round(FIXTURE_WIDTH * scale);
    out.height = Math.round(FIXTURE_HEIGHT * scale);
    const ctx = out.getContext("2d");
    if (!ctx) throw new Error("parity harness: 2D context unavailable");
    renderScene();
    ctx.fillStyle = FIXTURE_BACKGROUND;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(glCanvas, 0, 0, out.width, out.height);
    if (labelCanvas) ctx.drawImage(labelCanvas, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  };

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
