//! PIXI 7 parity renderer for the graph surface.
//!
//! Oracle only: the shipped renderer is the WebGL2 `GraphRenderer`. This class
//! draws the same frozen scene with Obsidian's primitives (one Graphics circle
//! + one Text per node, one white-sprite line per edge) so the dev harness can
//! measure the drawing delta before a production decision. `pixi.js` is imported
//! dynamically, so PIXI stays out of the app chunk. The app shell does not
//! import this module; the dev harness is its only consumer.
//!
//! Draw rules follow `graph-view.js` (recovered Obsidian 1.14 extraction):
//! `nodeScale = 1/sqrt(scale)`, circle radius `size * nodeScale` in world units,
//! label font `14 + size/4` at resolution 2 with 300 px wrap, edge sprites of
//! `lineSizeMult / scale` thickness, and the scale-driven edge fade.

import type * as Pixi from "pixi.js";
import type { GraphTransform } from "./types";

type PixiModule = typeof Pixi;

/** Same system stack as Obsidian's `getTextStyle()` / the label overlay. */
const FONT_STACK =
  'ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, "Inter", "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Microsoft YaHei Light", sans-serif';
const LABEL_WRAP_PX = 300;
/** Obsidian's lazy sprite budget: at most 50 node graphics per frame. */
const NODE_INIT_BUDGET = 50;

export interface PixiGraphData {
  /** Interleaved world positions. */
  positions: Float32Array;
  /** Obsidian `getSize()` radii, before `nodeSizeMult`. */
  sizes: Float32Array;
  /** Normalized RGB triples. */
  colors: Float32Array;
  /** Per-node alpha (unresolved links draw at 0.5). */
  alphas: Float32Array;
  /** Flat `[u0, v0, u1, v1, …]` edge indices. */
  edges: Uint32Array;
  edgeCount: number;
  /** Display labels, already formatted (`#tag`, basename without `.md`). */
  labels: string[];
}

export class PixiGraphRenderer {
  private readonly PIXI: PixiModule;
  private readonly app: Pixi.Application;
  private readonly hanger: Pixi.Container;
  private readonly edges: Pixi.Container;
  private readonly nodes: Pixi.Container;
  private readonly labels: Pixi.Container;
  private data: PixiGraphData | null = null;
  private view: GraphTransform = { scale: 1, ox: 0, oy: 0 };
  private edgeColor = 0x5c5c5c;
  private labelColor = "#d7d7d7";
  private nodeSizeMult = 1;
  private lineSizeMult = 1;
  private showArrows = false;
  private pendingNodes: number[] = [];
  private pendingEdges: number[] = [];

  private constructor(PIXI: PixiModule, canvas: HTMLCanvasElement) {
    this.PIXI = PIXI;
    if (PIXI.settings.RENDER_OPTIONS) {
      PIXI.settings.RENDER_OPTIONS.hello = false;
    }
    this.app = new PIXI.Application({
      view: canvas,
      width: 1,
      height: 1,
      resolution: 1,
      autoDensity: false,
      antialias: true,
      backgroundAlpha: 0,
      autoStart: false,
    });
    this.hanger = new PIXI.Container();
    this.edges = new PIXI.Container();
    this.nodes = new PIXI.Container();
    this.labels = new PIXI.Container();
    this.hanger.addChild(this.edges, this.nodes, this.labels);
    this.app.stage.addChild(this.hanger);
  }

  /** Load PIXI 7.2.4 on demand and wrap the canvas. */
  static async create(canvas: HTMLCanvasElement): Promise<PixiGraphRenderer> {
    // A static import would put the ~487 KB renderer in the production graph
    // chunk; this oracle is dev-only, so PIXI is loaded on demand.
    const PIXI = await import("pixi.js");
    return new PixiGraphRenderer(PIXI, canvas);
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.app.renderer.resolution = Math.max(1, dpr);
    this.app.renderer.resize(cssW, cssH);
    this.render();
  }

  setData(data: PixiGraphData): void {
    this.clearScene();
    this.data = data;
    this.pendingNodes = Array.from({ length: data.labels.length }, (_, i) => i);
    this.pendingEdges = Array.from({ length: data.edgeCount }, (_, i) => i);
  }

  setView(view: GraphTransform): void {
    this.view = view;
  }

  setEdgeColor(rgb: [number, number, number]): void {
    this.edgeColor = rgbHex(rgb[0], rgb[1], rgb[2]);
  }

  setLabelColor(css: string): void {
    this.labelColor = css;
  }

  setNodeSizeMult(mult: number): void {
    this.nodeSizeMult = mult;
  }

  setLineSizeMult(mult: number): void {
    this.lineSizeMult = mult;
  }

  setShowArrows(value: boolean): void {
    this.showArrows = value;
  }

  /**
   * Build up to 50 node graphics and the remaining edge sprites, then render.
   * Returns `true` while the scene still has pending display objects.
   */
  render(): boolean {
    if (!this.data) return false;
    let built = 0;
    while (this.pendingNodes.length > 0 && built < NODE_INIT_BUDGET) {
      const index = this.pendingNodes.shift();
      if (index !== undefined) this.buildNode(index);
      built++;
    }
    while (this.pendingEdges.length > 0) {
      const index = this.pendingEdges.shift();
      if (index !== undefined) this.buildEdge(index);
    }
    this.hanger.position.set(this.view.ox, this.view.oy);
    this.hanger.scale.set(this.view.scale);
    this.app.render();
    return this.pendingNodes.length > 0;
  }

  /** Pick the nearest node whose world-space disc contains the point. */
  pickNode(cssX: number, cssY: number): number {
    const data = this.data;
    if (!data || this.view.scale <= 0) return -1;
    const wx = (cssX - this.view.ox) / this.view.scale;
    const wy = (cssY - this.view.oy) / this.view.scale;
    const nodeScale = this.nodeScale();
    let best = -1;
    let bestD2 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < data.labels.length; i++) {
      const radius = (data.sizes[i] ?? 8) * this.nodeSizeMult * nodeScale;
      const dx = wx - data.positions[i * 2];
      const dy = wy - data.positions[i * 2 + 1];
      const d2 = dx * dx + dy * dy;
      if (d2 <= radius * radius && d2 < bestD2) {
        best = i;
        bestD2 = d2;
      }
    }
    return best;
  }

  dispose(): void {
    this.clearScene();
    this.app.destroy(true, { children: true, texture: false });
  }

  private nodeScale(): number {
    return Math.sqrt(1 / Math.max(this.view.scale, 0.001));
  }

  private clearScene(): void {
    for (const layer of [this.edges, this.nodes, this.labels]) {
      for (const child of layer.removeChildren()) {
        child.destroy({ children: true, texture: false });
      }
    }
    this.pendingNodes = [];
    this.pendingEdges = [];
    this.data = null;
  }

  private buildNode(index: number): void {
    const data = this.data;
    if (!data) return;
    const x = data.positions[index * 2];
    const y = data.positions[index * 2 + 1];
    const size = (data.sizes[index] ?? 8) * this.nodeSizeMult;
    const nodeScale = this.nodeScale();
    if (!this.isVisible(x, y, size * nodeScale * this.view.scale)) return;

    const circle = new this.PIXI.Graphics();
    circle.beginFill(0xffffff);
    circle.drawCircle(100, 100, 100);
    circle.endFill();
    circle.pivot.set(100, 100);
    circle.position.set(x, y);
    circle.scale.set((size / 100) * nodeScale);
    circle.tint = rgbHex(
      data.colors[index * 3] ?? 1,
      data.colors[index * 3 + 1] ?? 1,
      data.colors[index * 3 + 2] ?? 1,
    );
    circle.alpha = data.alphas[index] ?? 1;
    circle.eventMode = "static";
    circle.cursor = "pointer";
    circle.zIndex = 1;
    this.nodes.addChild(circle);

    const label = new this.PIXI.Text(
      data.labels[index] ?? "",
      new this.PIXI.TextStyle({
        fontSize: 14 + size / 4,
        fill: this.labelColor,
        fontFamily: FONT_STACK,
        wordWrap: true,
        wordWrapWidth: LABEL_WRAP_PX,
        align: "center",
      }),
    );
    label.anchor.set(0.5, 0);
    label.resolution = 2;
    label.eventMode = "none";
    label.position.set(x, y + (size + 5) * nodeScale);
    label.scale.set(nodeScale);
    label.zIndex = 2;
    this.labels.addChild(label);
  }

  private buildEdge(index: number): void {
    const data = this.data;
    if (!data) return;
    const source = data.edges[index * 2];
    const target = data.edges[index * 2 + 1];
    if (source === undefined || target === undefined) return;
    const sx = data.positions[source * 2];
    const sy = data.positions[source * 2 + 1];
    const tx = data.positions[target * 2];
    const ty = data.positions[target * 2 + 1];
    const dx = tx - sx;
    const dy = ty - sy;
    const distance = Math.hypot(dx, dy);
    const nodeScale = this.nodeScale();
    const sourceSize = (data.sizes[source] ?? 8) * this.nodeSizeMult * nodeScale;
    const targetSize = (data.sizes[target] ?? 8) * this.nodeSizeMult * nodeScale;
    const thickness = this.lineSizeMult / Math.max(this.view.scale, 0.001);
    if (distance <= sourceSize + targetSize) return;
    if (
      !this.isVisible(
        Math.min(sx, tx),
        Math.min(sy, ty),
        Math.max(distance, thickness),
      )
    ) {
      return;
    }

    const container = new this.PIXI.Container();
    container.position.set(sx, sy);
    container.rotation = Math.atan2(dy, dx);
    const line = new this.PIXI.Sprite(this.PIXI.Texture.WHITE);
    line.x = sourceSize;
    line.y = -thickness / 2;
    line.width = distance - sourceSize - targetSize;
    line.height = thickness;
    line.tint = this.edgeColor;
    const alpha = Math.max(0, Math.min(1, 2 * (this.view.scale - 0.3)));
    line.alpha = alpha;
    container.addChild(line);
    if (this.showArrows) {
      const arrow = new this.PIXI.Graphics();
      arrow.beginFill(0xffffff);
      arrow.drawPolygon([0, 0, -4, -2, -3, 0, -4, 2]);
      arrow.endFill();
      arrow.tint = this.edgeColor;
      arrow.alpha = alpha;
      arrow.position.set(distance - targetSize - 1, 0);
      arrow.scale.set(
        2 *
          Math.sqrt(this.lineSizeMult) /
          Math.max(this.view.scale, 0.001),
      );
      container.addChild(arrow);
    }
    this.edges.addChild(container);
  }

  private isVisible(x: number, y: number, radius: number): boolean {
    const screenX = x * this.view.scale + this.view.ox;
    const screenY = y * this.view.scale + this.view.oy;
    const width = this.app.renderer.screen.width;
    const height = this.app.renderer.screen.height;
    return (
      screenX + radius >= 0 &&
      screenX - radius <= width &&
      screenY + radius >= 0 &&
      screenY - radius <= height
    );
  }
}

function rgbHex(r: number, g: number, b: number): number {
  const red = Math.max(0, Math.min(255, Math.round(r * 255)));
  const green = Math.max(0, Math.min(255, Math.round(g * 255)));
  const blue = Math.max(0, Math.min(255, Math.round(b * 255)));
  return (red << 16) | (green << 8) | blue;
}
