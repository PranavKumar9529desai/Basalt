/** Pure viewport camera: world center, log2 zoom, and damped targets. */

export const MIN_ZOOM = -4;
export const MAX_ZOOM = 1;
export const ZOOM_BREAKPOINT = -1.7;
export const SNAP_EPSILON = 0.01;
export const DAMPING_BASE = 0.984;
export const WHEEL_PAN_DAMPING = 0.93;
export const ZOOM_STEP = 0.5;

const MIN_SCALE = 0.0625;
const MAX_FIT_SCALE = 1;

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasBBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CanvasViewportState {
  type: "canvas";
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  spaceHeld: boolean;
  domCenter: CanvasPoint;
  wheelDeltaY?: number;
  isMac?: boolean;
}

function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 0;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export class CanvasCamera {
  x = 0;
  y = 0;
  zoom = 0;
  scale = 1;
  tx = 0;
  ty = 0;
  tZoom = 0;
  viewportWidth = 0;
  viewportHeight = 0;
  zoomCenter: CanvasPoint | null = null;
  finishViewportAnimation = false;

  constructor(viewportWidth = 0, viewportHeight = 0) {
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;
  }

  setViewportSize(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  setViewport(x: number, y: number, zoom: number, immediate = false): void {
    const nextZoom = clampZoom(zoom);
    this.tx = x;
    this.ty = y;
    this.tZoom = nextZoom;
    this.zoomCenter = null;
    if (immediate) {
      this.x = x;
      this.y = y;
      this.zoom = nextZoom;
      this.scale = 2 ** nextZoom;
      this.finishViewportAnimation = false;
    }
  }

  panBy(dxWorld: number, dyWorld: number, immediate = false): void {
    if (immediate) {
      this.x += dxWorld;
      this.y += dyWorld;
      this.tx = this.x;
      this.ty = this.y;
      return;
    }
    this.tx += dxWorld;
    this.ty += dyWorld;
  }

  zoomBy(
    deltaZoom: number,
    domCenter?: CanvasPoint,
    immediate = false,
  ): void {
    this.tZoom = clampZoom(this.tZoom + deltaZoom);
    this.zoomCenter = domCenter ?? { x: 0, y: 0 };
    if (immediate) {
      this.finishViewportAnimation = true;
      this.tick(0);
    }
  }

  resetZoom(): void {
    this.tZoom = 0;
    this.zoomCenter = { x: 0, y: 0 };
  }

  zoomToBbox(bbox: CanvasBBox, immediate = false): void {
    if (this.viewportWidth === 0 || this.viewportHeight === 0) return;
    const width = bbox.maxX - bbox.minX;
    const height = bbox.maxY - bbox.minY;
    const rawScale = Math.min(
      this.viewportWidth / (1.1 * width),
      this.viewportHeight / (1.1 * height),
    );
    const scale = Math.min(
      MAX_FIT_SCALE,
      Math.max(MIN_SCALE, rawScale),
    );
    this.tx = (bbox.minX + bbox.maxX) / 2;
    this.ty = (bbox.minY + bbox.maxY) / 2;
    this.zoomCenter = null;
    this.tZoom = Math.log2(scale);
    if (immediate) {
      this.x = this.tx;
      this.y = this.ty;
      this.zoom = this.tZoom;
      this.scale = 2 ** this.zoom;
      this.finishViewportAnimation = false;
    }
  }

  panIntoView(bbox: CanvasBBox, pad = this.gridSpacing()): void {
    const expanded: CanvasBBox = {
      minX: bbox.minX - pad,
      minY: bbox.minY - pad,
      maxX: bbox.maxX + pad,
      maxY: bbox.maxY + pad,
    };
    const view = this.getViewportBBox();
    if (
      expanded.maxX - expanded.minX > view.maxX - view.minX ||
      expanded.maxY - expanded.minY > view.maxY - view.minY
    ) {
      this.zoomToBbox(expanded);
      return;
    }
    if (expanded.minX < view.minX) {
      this.tx = this.x + expanded.minX - view.minX;
    }
    if (expanded.minY < view.minY) {
      this.ty = this.y + expanded.minY - view.minY;
    }
    if (expanded.maxX > view.maxX) {
      this.tx = this.x + expanded.maxX - view.maxX;
    }
    if (expanded.maxY > view.maxY) {
      this.ty = this.y + expanded.maxY - view.maxY;
    }
  }

  applyWheel(input: CanvasWheelInput): void {
    let deltaX = input.deltaX;
    let deltaY = input.deltaY;
    if (input.deltaMode === 1) {
      deltaX *= 40;
      deltaY *= 40;
    } else if (input.deltaMode === 2) {
      deltaX *= 800;
      deltaY *= 800;
    }

    const zoomIntent = input.ctrlKey || input.metaKey || input.spaceHeld;
    if (zoomIntent) {
      let delta = -deltaY / 300;
      if (input.isMac && !Number.isInteger(deltaY)) {
        delta *= 2;
      }
      this.zoomBy(delta, deltaY < 0 ? input.domCenter : undefined);
    } else if (input.shiftKey && deltaX === 0) {
      this.tx += (deltaY / this.scale) * WHEEL_PAN_DAMPING;
    } else {
      this.tx += (deltaX / this.scale) * WHEEL_PAN_DAMPING;
      this.ty += (deltaY / this.scale) * WHEEL_PAN_DAMPING;
    }

    const discreteMouseWheel =
      deltaX === 0 &&
      typeof input.wheelDeltaY === "number" &&
      Number.isInteger(input.wheelDeltaY) &&
      Math.abs(input.wheelDeltaY) === 120 &&
      input.wheelDeltaY !== -3 * input.deltaY;
    if (!discreteMouseWheel) {
      this.finishViewportAnimation = true;
    }
  }

  tick(dtMs: number): boolean {
    const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    let o = DAMPING_BASE ** dt;
    if (this.finishViewportAnimation) {
      o = 0;
      this.finishViewportAnimation = false;
    }
    const a = 1 - o;

    this.tZoom = clampZoom(this.tZoom);
    const targetZoom = this.tZoom;
    const zoomDelta = targetZoom - this.zoom;
    if (zoomDelta === 0) {
      this.zoom = targetZoom;
      this.scale = 2 ** this.zoom;
    } else {
      const oldScale = this.scale;
      const snapZoom = Math.abs(zoomDelta) < SNAP_EPSILON || a === 1;
      this.zoom = snapZoom ? targetZoom : this.zoom + zoomDelta * a;
      this.scale = 2 ** this.zoom;
      if (this.zoomCenter) {
        this.x -= this.zoomCenter.x / this.scale - this.zoomCenter.x / oldScale;
        this.y -= this.zoomCenter.y / this.scale - this.zoomCenter.y / oldScale;
        this.tx = this.x;
        this.ty = this.y;
      }
    }

    const dx = this.tx - this.x;
    if (a === 1 || Math.abs(dx) < SNAP_EPSILON) {
      this.x = this.tx;
    } else if (dx !== 0) {
      this.x += dx * a;
    }
    const dy = this.ty - this.y;
    if (a === 1 || Math.abs(dy) < SNAP_EPSILON) {
      this.y = this.ty;
    } else if (dy !== 0) {
      this.y += dy * a;
    }

    return this.x !== this.tx || this.y !== this.ty || this.zoom !== this.tZoom;
  }

  posFromDom(domPt: CanvasPoint): CanvasPoint {
    return {
      x: this.x + domPt.x / this.scale,
      y: this.y + domPt.y / this.scale,
    };
  }

  domFromPos(worldPt: CanvasPoint): CanvasPoint {
    return {
      x: (worldPt.x - this.x) * this.scale,
      y: (worldPt.y - this.y) * this.scale,
    };
  }

  getViewportBBox(): CanvasBBox {
    const halfWidth = this.viewportWidth / 2 / this.scale;
    const halfHeight = this.viewportHeight / 2 / this.scale;
    return {
      minX: this.x - halfWidth,
      minY: this.y - halfHeight,
      maxX: this.x + halfWidth,
      maxY: this.y + halfHeight,
    };
  }

  gridSpacing(): number {
    if (this.zoom < -3.3) return 160;
    if (this.zoom < -2.16) return 80;
    if (this.zoom < -0.91) return 40;
    return 20;
  }

  zoomMultiplier(): number {
    return Math.sqrt(1 / this.scale);
  }

  isZoomedOut(): boolean {
    return this.zoom <= ZOOM_BREAKPOINT;
  }

  cssTransform(): string {
    const w = this.viewportWidth;
    const h = this.viewportHeight;
    return `translate(${w / 2}px, ${h / 2}px) scale(${this.scale}) translate(${-this.x}px, ${-this.y}px)`;
  }

  getState(): CanvasViewportState {
    return { type: "canvas", x: this.x, y: this.y, zoom: this.zoom };
  }

  restoreState(raw: unknown): boolean {
    if (!raw || typeof raw !== "object") return false;
    const record = raw as Record<string, unknown>;
    if (record.type !== "canvas") return false;

    if (
      isFiniteNumber(record.x) &&
      isFiniteNumber(record.y) &&
      isFiniteNumber(record.zoom)
    ) {
      if (record.x === 0 && record.y === 0 && record.zoom === 0) return false;
      this.setViewport(record.x, record.y, record.zoom, true);
      return true;
    }

    const pan = record.pan;
    if (!pan || typeof pan !== "object") return false;
    const panRecord = pan as Record<string, unknown>;
    if (
      !isFiniteNumber(panRecord.x) ||
      !isFiniteNumber(panRecord.y) ||
      !isFiniteNumber(record.zoom) ||
      record.zoom <= 0
    ) {
      return false;
    }
    if (panRecord.x === 0 && panRecord.y === 0 && record.zoom === 1) return false;

    const zoom = clampZoom(Math.log2(record.zoom));
    const scale = 2 ** zoom;
    const x = (this.viewportWidth / 2 - panRecord.x) / scale;
    const y = (this.viewportHeight / 2 - panRecord.y) / scale;
    this.setViewport(x, y, zoom, true);
    return true;
  }
}
