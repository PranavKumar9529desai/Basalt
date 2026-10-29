// Local-graph mode (ADR-031 §3 graph split): BFS reachability from a root
// note, plus the subset re-map (full idx -> subset idx) the engine feeds to
// the renderer and the wasm worker.
import { computeNodeSize } from "./nodeScale";

/** Set of full indices reachable from `root` within `depth` hops with optional directional filtering. */
export function bfsReachable(
  adj: number[][],
  root: number,
  depth: number,
  forwardAdj?: number[][],
  backwardAdj?: number[][],
  forelinks = true,
  backlinks = true,
): Set<number> {
  const visited = new Set<number>([root]);
  let currentLayer = [root];
  const useDirectional =
    forwardAdj !== undefined &&
    backwardAdj !== undefined &&
    (!forelinks || !backlinks);

  for (let d = 0; d < depth; d++) {
    const nextLayer: number[] = [];
    for (const u of currentLayer) {
      if (useDirectional) {
        if (forelinks) {
          for (const v of forwardAdj[u] ?? []) {
            if (!visited.has(v)) {
              visited.add(v);
              nextLayer.push(v);
            }
          }
        }
        if (backlinks) {
          for (const v of backwardAdj[u] ?? []) {
            if (!visited.has(v)) {
              visited.add(v);
              nextLayer.push(v);
            }
          }
        }
      } else {
        for (const v of adj[u] ?? []) {
          if (!visited.has(v)) {
            visited.add(v);
            nextLayer.push(v);
          }
        }
      }
    }
    currentLayer = nextLayer;
  }
  return visited;
}

/**
 * Restrict `visible` to nodes within `depth` of `rootPath`. Returns null when
 * no root resolves (no local-root selected, or the path is not in the graph).
 */
export function localSubset(
  visible: readonly number[],
  adj: number[][],
  rootPath: string | null,
  depth: number,
  paths: string[],
  directional?: {
    forwardAdj?: number[][];
    backwardAdj?: number[][];
    forelinks?: boolean;
    backlinks?: boolean;
  },
): number[] | null {
  if (!rootPath) return null;
  const root = paths.indexOf(rootPath);
  if (root < 0) return null;
  const reach = bfsReachable(
    adj,
    root,
    depth,
    directional?.forwardAdj,
    directional?.backwardAdj,
    directional?.forelinks ?? true,
    directional?.backlinks ?? true,
  );
  return visible.filter((i) => reach.has(i));
}

export interface SubsetResult {
  map: number[]; // subset idx -> full idx
  edges: Uint32Array;
  edgeWeights: Float32Array;
  adj: number[][];
  edgeAdj: number[][];
  sizes: Float32Array;
}

export interface SubsetInputs {
  visible: readonly number[];
  fullEdges: Uint32Array;
  fullWeights: Float32Array;
  scaleInputs: Float32Array;
  interlinks?: boolean;
  localRootIdx?: number | null;
}
/** Remap a visible subset to subset-indexed edges/adjacency/sizes. */
export function buildSubset({
  visible,
  fullEdges,
  fullWeights,
  scaleInputs,
  interlinks = true,
  localRootIdx = null,
}: SubsetInputs): SubsetResult {
  const fullCount = scaleInputs.length;
  const fullToSub = new Int32Array(fullCount).fill(-1);
  const n = visible.length;
  const map: number[] = [];
  for (let sub = 0; sub < n; sub++) {
    const full = visible[sub];
    if (full < fullCount) fullToSub[full] = sub;
    map.push(full);
  }

  // Per-node radius from sizing importance (local focal note gets max size).
  const sizes = new Float32Array(n);
  for (let sub = 0; sub < n; sub++) {
    const full = map[sub];
    if (localRootIdx !== null && localRootIdx >= 0 && full === localRootIdx) {
      sizes[sub] = computeNodeSize(99);
      continue;
    }
    sizes[sub] = computeNodeSize(scaleInputs[full]);
  }

  const maxEdges = fullEdges.length / 2;
  const edgeBuf = new Uint32Array(maxEdges * 2);
  const weightBuf = new Float32Array(maxEdges);
  let edgeCount = 0;

  for (let e = 0; e < fullEdges.length; e += 2) {
    const fullU = fullEdges[e];
    const fullV = fullEdges[e + 1];
    if (
      !interlinks &&
      localRootIdx !== null &&
      localRootIdx >= 0 &&
      fullU !== localRootIdx &&
      fullV !== localRootIdx
    ) {
      continue;
    }
    const u = fullU < fullCount ? fullToSub[fullU] : -1;
    const v = fullV < fullCount ? fullToSub[fullV] : -1;
    if (u >= 0 && v >= 0) {
      edgeBuf[edgeCount * 2] = u;
      edgeBuf[edgeCount * 2 + 1] = v;
      weightBuf[edgeCount] = fullWeights[e >> 1] ?? 1;
      edgeCount++;
    }
  }

  const edges = edgeBuf.subarray(0, edgeCount * 2);
  const edgeWeights = weightBuf.subarray(0, edgeCount);

  const adj: number[][] = map.map(() => []);
  const edgeAdj: number[][] = map.map(() => []);
  for (let e = 0; e < edges.length; e += 2) {
    const u = edges[e];
    const v = edges[e + 1];
    adj[u].push(v);
    adj[v].push(u);
    const edgeIdx = e >> 1;
    edgeAdj[u].push(edgeIdx);
    edgeAdj[v].push(edgeIdx);
  }
  return { map, edges, edgeWeights, adj, edgeAdj, sizes };
}
