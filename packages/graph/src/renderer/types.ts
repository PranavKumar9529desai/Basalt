export interface GraphTransform {
  scale: number;
  ox: number;
  oy: number;
}

export interface GraphRenderStats {
  // CPU enqueue time per pass (JS-side cost of issuing GL calls), NOT GPU
  // time — the GL pipeline is async; a `gl.finish()` would be needed to
  // measure GPU cost and is far too expensive for the render hot path.
  edgeMs: number;
  nodeMs: number;
  arrowMs: number;
  totalMs: number;
  nodeCount: number;
  edgeCount: number;
}
