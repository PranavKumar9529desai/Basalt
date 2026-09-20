export interface GraphTransform {
  scale: number;
  ox: number;
  oy: number;
}

export interface GraphRenderStats {
  edgeMs: number;
  nodeMs: number;
  arrowMs: number;
  totalMs: number;
  nodeCount: number;
  edgeCount: number;
}
