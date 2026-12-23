// High-performance CPU spatial index for 2D node picking (O(1) hit testing).
// Eliminates offscreen WebGL pick passes and synchronous gl.readPixels stalls.
// Uses a flat, garbage-free linked-list grid arena.

// 4 MB of Int32 head slots. A settled 25k graph needs < 500k cells; a cover
// beyond this budget means diverged bounds, not a graph to pick.
const MAX_GRID_CELLS = 1_048_576;

export class SpatialGrid {
  private readonly minCellSize: number;
  private cellSize: number;
  private minX = 0;
  private minY = 0;
  private cols = 0;
  private rows = 0;
  private head: Int32Array = new Int32Array(0);
  private next: Int32Array = new Int32Array(0);
  private positions: Float32Array = new Float32Array(0);
  private sizes: Float32Array | null = null;
  private nodeCount = 0;
  private dirty = false;
  private warned = false;

  constructor(minCellSize = 50) {
    this.minCellSize = Math.max(1, minCellSize);
    this.cellSize = this.minCellSize;
  }

  get count(): number {
    return this.nodeCount;
  }

  get cellCount(): number {
    this.ensureBuilt();
    return this.cols * this.rows;
  }

  /**
   * Mark the grid stale with the latest buffers in O(1) without rebuilding
   * buckets. Buckets are rebuilt lazily on the next spatial query.
   */
  markDirty(positions: Float32Array, sizes?: Float32Array, count?: number): void {
    const n = count ?? (positions.length >> 1);
    this.nodeCount = n;
    this.positions = positions;
    this.sizes = sizes ?? null;
    this.dirty = true;
  }

  /**
   * Rebuild the spatial grid from current world positions immediately.
   * Dynamically scales `cellSize` so grid dimensions stay <= 260 x 260
   * at any finite coordinate span.
   */
  build(positions: Float32Array, sizes?: Float32Array, count?: number): void {
    this.markDirty(positions, sizes, count);
    this.rebuild();
  }

  private ensureBuilt(): void {
    if (!this.dirty) return;
    this.rebuild();
  }

  private rebuild(): void {
    this.dirty = false;
    const n = this.nodeCount;
    const positions = this.positions;

    if (n === 0) {
      this.cols = 0;
      this.rows = 0;
      return;
    }

    // Compute finite bounding box (skip any non-finite coordinates safely).
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < n; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minY) ||
      !Number.isFinite(maxY)
    ) {
      this.cols = 0;
      this.rows = 0;
      this.nodeCount = 0;
      return;
    }

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    this.cellSize = Math.max(this.minCellSize, Math.max(spanX, spanY) / 256);

    const pad = this.cellSize;
    this.minX = minX - pad;
    this.minY = minY - pad;
    const w = Math.max(1, spanX + pad * 2);
    const h = Math.max(1, spanY + pad * 2);
    if (!Number.isFinite(w) || !Number.isFinite(h)) {
      if (!this.warned) {
        console.warn("[graph] spatial grid skipped: invalid bounds", { w, h });
        this.warned = true;
      }
      this.cols = 0;
      this.rows = 0;
      this.nodeCount = 0;
      return;
    }

    this.cols = Math.ceil(w / this.cellSize);
    this.rows = Math.ceil(h / this.cellSize);
    const cellCount = this.cols * this.rows;
    if (cellCount > MAX_GRID_CELLS) {
      if (!this.warned) {
        console.warn("[graph] spatial grid skipped: cell budget", {
          w,
          h,
          cellCount,
        });
        this.warned = true;
      }
      this.cols = 0;
      this.rows = 0;
      this.nodeCount = 0;
      return;
    }

    if (this.head.length < cellCount) {
      this.head = new Int32Array(Math.ceil(cellCount * 1.2));
    }
    this.head.fill(-1, 0, cellCount);

    if (this.next.length < n) {
      this.next = new Int32Array(Math.ceil(n * 1.2));
    }

    // Insert each finite node into its cell bucket (linked list in flat array)
    const invCell = 1 / this.cellSize;
    const cols = this.cols;
    const rows = this.rows;
    const originX = this.minX;
    const originY = this.minY;

    for (let i = 0; i < n; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const cx = Math.max(0, Math.min(cols - 1, Math.floor((x - originX) * invCell)));
      const cy = Math.max(0, Math.min(rows - 1, Math.floor((y - originY) * invCell)));
      const cellIdx = cy * cols + cx;
      this.next[i] = this.head[cellIdx];
      this.head[cellIdx] = i;
    }
  }

  /**
   * Find node index closest to world coordinate (wx, wy) within hit radius.
   * Returns -1 if no node is within hit range.
   */
  pick(wx: number, wy: number, scale: number, nodeSizeMult = 1): number {
    const n = this.nodeCount;
    if (n === 0 || scale <= 0) {
      return -1;
    }
    this.ensureBuilt();
    if (this.cols === 0 || this.rows === 0) {
      return -1;
    }

    const invCell = 1 / this.cellSize;
    const centerCol = Math.floor((wx - this.minX) * invCell);
    const centerRow = Math.floor((wy - this.minY) * invCell);

    // Search dynamic neighborhood around cursor cell based on max hit radius.
    const maxNodeHitWorld =
      ((Math.max(
        2.5,
        2 * 30 * Math.sqrt(Math.max(scale, 0.001)) * nodeSizeMult,
      ) +
        6) *
        0.5) /
      scale;
    const cellRadius = Math.max(
      1,
      Math.min(4, Math.ceil(maxNodeHitWorld / this.cellSize)),
    );
    const minCol = Math.max(0, centerCol - cellRadius);
    const maxCol = Math.min(this.cols - 1, centerCol + cellRadius);
    const minRow = Math.max(0, centerRow - cellRadius);
    const maxRow = Math.min(this.rows - 1, centerRow + cellRadius);

    let bestHit = -1;
    let bestDistSq = Infinity;

    const pos = this.positions;
    const sizes = this.sizes;

    for (let r = minRow; r <= maxRow; r++) {
      const rowOffset = r * this.cols;
      for (let c = minCol; c <= maxCol; c++) {
        let nodeIdx = this.head[rowOffset + c];
        while (nodeIdx !== -1) {
          const nx = pos[nodeIdx * 2];
          const ny = pos[nodeIdx * 2 + 1];
          const dx = wx - nx;
          const dy = wy - ny;
          const distSq = dx * dx + dy * dy;

          // `sizes` is Obsidian's getSize() radius; the drawn diameter is
          // 2 * radius * sqrt(scale). Add the +6px forgiving pad.
          const baseSize = sizes ? sizes[nodeIdx] : 8;
          const pxDiameter =
            Math.max(
              2.5,
              2 * baseSize * Math.sqrt(Math.max(scale, 0.001)) * nodeSizeMult,
            ) + 6;
          const hitRadiusWorld = (pxDiameter * 0.5) / scale;
          const hitRadiusSq = hitRadiusWorld * hitRadiusWorld;

          if (distSq <= hitRadiusSq && distSq < bestDistSq) {
            bestDistSq = distSq;
            bestHit = nodeIdx;
          }

          nodeIdx = this.next[nodeIdx];
        }
      }
    }

    return bestHit;
  }

  /**
   * Query all node indices located within the world-space bounding box [minWx, minWy, maxWx, maxWy].
   * Clamps queries to the grid dimensions, skipping empty space in O(cells) time.
   */
  queryBounds(minWx: number, minWy: number, maxWx: number, maxWy: number): number[] {
    const n = this.nodeCount;
    if (
      n === 0 ||
      !Number.isFinite(minWx) ||
      !Number.isFinite(minWy) ||
      !Number.isFinite(maxWx) ||
      !Number.isFinite(maxWy)
    ) {
      return [];
    }
    this.ensureBuilt();
    if (this.cols === 0 || this.rows === 0) {
      return [];
    }

    const invCell = 1 / this.cellSize;
    const cMin = Math.max(0, Math.min(this.cols - 1, Math.floor((minWx - this.minX) * invCell)));
    const cMax = Math.max(0, Math.min(this.cols - 1, Math.floor((maxWx - this.minX) * invCell)));
    const rMin = Math.max(0, Math.min(this.rows - 1, Math.floor((minWy - this.minY) * invCell)));
    const rMax = Math.max(0, Math.min(this.rows - 1, Math.floor((maxWy - this.minY) * invCell)));

    if (cMin > cMax || rMin > rMax) return [];

    const result: number[] = [];
    const pos = this.positions;

    for (let r = rMin; r <= rMax; r++) {
      const rowOffset = r * this.cols;
      for (let c = cMin; c <= cMax; c++) {
        let nodeIdx = this.head[rowOffset + c];
        while (nodeIdx !== -1) {
          const x = pos[nodeIdx * 2];
          const y = pos[nodeIdx * 2 + 1];
          if (x >= minWx && x <= maxWx && y >= minWy && y <= maxWy) {
            result.push(nodeIdx);
          }
          nodeIdx = this.next[nodeIdx];
        }
      }
    }

    return result;
  }
}
