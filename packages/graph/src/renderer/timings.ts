//! Per-pass GPU timing via `EXT_disjoint_timer_query_webgl2`.
//!
//! `GraphRenderStats` measures the *JS cost of issuing* GL calls, which is
//! useless for deciding where the frame budget goes: the pipeline is async, so
//! enqueueing a 25k-instance draw costs microseconds while the GPU spends tens
//! of milliseconds rasterizing it. This timer brackets individual passes with
//! `TIME_ELAPSED_EXT` queries and harvests the results a few frames later,
//! which is the only honest attribution available without a native profiler.
//!
//! Cost when unsupported (no extension, software rasterizer): one lookup at
//! construction, then every call returns immediately. Cost when supported: one
//! query pair per pass per frame, results harvested when the driver reports
//! them — no blocking, no `gl.finish()`, no `readPixels`.

/** Rolling per-pass GPU milliseconds, keyed by pass label. */
export type GpuPassTimings = Record<string, number>;

interface PendingQuery {
  label: string;
  query: WebGLQuery;
}

/** Smoothing factor for the reported per-pass average. */
const EMA = 0.2;
/** Queries can be dropped by the driver; keep the queue bounded. */
const MAX_PENDING = 96;

export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  // Only the two extension enums live on the extension object; the result
  // enums are WebGL2 core (`gl.QUERY_RESULT*`). Reading them off the extension
  // yields `undefined`, which makes `getQueryParameter` raise INVALID_ENUM.
  private readonly ext: {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;

  private readonly averages = new Map<string, number>();
  private readonly pending: PendingQuery[] = [];
  private openLabel: string | null = null;
  private openQuery: WebGLQuery | null = null;

  readonly supported: boolean;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as
      | GpuTimer["ext"]
      | null;
    this.supported = this.ext !== null;
  }

  /** Start timing `label`. A nested or already-open bracket is ignored. */
  begin(label: string): void {
    const ext = this.ext;
    if (!ext || this.openQuery) return;
    const query = this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.openQuery = query;
    this.openLabel = label;
  }

  /** Close the open bracket and queue the query for harvesting. */
  end(): void {
    const ext = this.ext;
    if (!ext || !this.openQuery) return;
    this.gl.endQuery(ext.TIME_ELAPSED_EXT);
    if (this.openLabel) this.pending.push({ label: this.openLabel, query: this.openQuery });
    if (this.pending.length > MAX_PENDING) {
      const dropped = this.pending.shift();
      if (dropped) this.gl.deleteQuery(dropped.query);
    }
    this.openQuery = null;
    this.openLabel = null;
  }

  /**
   * Harvest finished queries. Call once per frame: results only become
   * available some frames after the bracket closes, and a disjoint event
   * (context switch, power state change) invalidates everything in flight.
   */
  poll(): void {
    const ext = this.ext;
    if (!ext) return;
    if (this.gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const item of this.pending) this.gl.deleteQuery(item.query);
      this.pending.length = 0;
      this.averages.clear();
      return;
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const item = this.pending[i];
      const available = this.gl.getQueryParameter(
        item.query,
        this.gl.QUERY_RESULT_AVAILABLE,
      );
      if (!available) continue;
      const ns = this.gl.getQueryParameter(item.query, this.gl.QUERY_RESULT) as number;
      const previous = this.averages.get(item.label);
      const ms = ns / 1e6;
      this.averages.set(item.label, previous === undefined ? ms : previous + (ms - previous) * EMA);
      this.gl.deleteQuery(item.query);
      this.pending.splice(i, 1);
    }
  }

  /** Latest per-pass averages in milliseconds, or `null` before the first harvest. */
  result(): GpuPassTimings | null {
    if (this.averages.size === 0) return null;
    const out: GpuPassTimings = {};
    for (const [label, ms] of this.averages) out[label] = Math.round(ms * 100) / 100;
    return out;
  }
}
