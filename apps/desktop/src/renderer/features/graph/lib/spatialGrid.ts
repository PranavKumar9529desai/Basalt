// High-performance CPU spatial index for 2D node picking (O(1) hit testing).
// Eliminates offscreen WebGL pick passes and synchronous gl.readPixels stalls.
// Uses a flat, garbage-free linked-list grid arena.

// 4 MB of Int32 head slots. A settled 25k graph needs < 500k cells; a cover
// beyond this budget means diverged bounds, not a graph to pick.
const MAX_GRID_CELLS = 1_048_576;

export class SpatialGrid {
  private readonly cellSize: number;
  private minX = 0;
  private minY = 0;
  private cols = 0;
  private rows = 0;
  private head: Int32Array = new Int32Array(0);
  private next: Int32Array = new Int32Array(0);
  private positions: Float32Array = new Float32Array(0);
  private sizes: Float32Array | null = null;
  private nodeCount = 0;
  private warned = false;

  constructor(cellSize = 50) {
    this.cellSize = cellSize;
  }

  get count(): number {
    return this.nodeCount;
  }

  /**
   * Rebuild the spatial grid from current world positions.
   * Runs in < 0.5ms for 25k nodes with zero object allocations.
   */
  build(positions: Float32Array, sizes?: Float32Array, count?: number): void {
    const n = count ?? (positions.length >> 1);
    this.nodeCount = n;
    this.positions = positions;
    this.sizes = sizes ?? null;

    if (n === 0) {
      this.cols = 0;
      this.rows = 0;
      return;
    }

    // Compute bounding box
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < n; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    const pad = this.cellSize;
    this.minX = minX - pad;
    this.minY = minY - pad;
    const w = Math.max(1, maxX - minX + pad * 2);
    const h = Math.max(1, maxY - minY + pad * 2);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w > 1e7 || h > 1e7) {
      // A diverged simulation would crash the draw loop on an impossible
      // grid allocation; disable picking/labels for this frame instead.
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
      // A 1e6-wide bound is finite but still tens of millions of cells; the
      // old guard only checked the span and could allocate a multi-GB head.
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

    // Insert each node into its cell bucket (linked list in flat array)
    const invCell = 1 / this.cellSize;
    const cols = this.cols;
    const rows = this.rows;
    const originX = this.minX;
    const originY = this.minY;

    for (let i = 0; i < n; i++) {
      const cx = Math.max(0, Math.min(cols - 1, Math.floor((positions[i * 2] - originX) * invCell)));
      const cy = Math.max(0, Math.min(rows - 1, Math.floor((positions[i * 2 + 1] - originY) * invCell)));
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
    if (n === 0 || this.cols === 0 || this.rows === 0 || scale <= 0) {
      return -1;
    }

    const invCell = 1 / this.cellSize;
    const centerCol = Math.floor((wx - this.minX) * invCell);
    const centerRow = Math.floor((wy - this.minY) * invCell);

    // Search 3x3 neighborhood around cursor cell
    const minCol = Math.max(0, centerCol - 1);
    const maxCol = Math.min(this.cols - 1, centerCol + 1);
    const minRow = Math.max(0, centerRow - 1);
    const maxRow = Math.min(this.rows - 1, centerRow + 1);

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
      this.cols === 0 ||
      this.rows === 0 ||
      !Number.isFinite(minWx) ||
      !Number.isFinite(minWy) ||
      !Number.isFinite(maxWx) ||
      !Number.isFinite(maxWy)
    ) {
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
