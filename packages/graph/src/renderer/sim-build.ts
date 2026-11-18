// Pure build math for the GPU force simulation — no WebGL, so every number is
// testable headlessly. Mirrors the CPU engine's setup (`ForceGraph::new` +
// `LayoutGraph`): the same phyllotaxis seed, the same degree-driven spring
// split, the same CSR neighbour layout.

import { SEED_RADIUS_STEP } from "./sim-params";

/** Golden angle used by the seed spiral. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Initial per-node state: golden-angle spiral, zero velocity.
 *
 * Returns `count` RGBA tuples — `(x, y, vx, vy)` — that `GraphSim` uploads as
 * the position/velocity state texture. Node 0 sits one step out and successive
 * nodes spiral further with radius `20 * sqrt(i + 1)`, matching
 * `ForceGraph::new` exactly: both engines must start from the same scatter or
 * they settle into different layouts.
 */
export function goldenSpiralSeed(
  count: number,
  center: [number, number],
): Float32Array {
  const state = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = SEED_RADIUS_STEP * Math.sqrt(i + 1);
    const a = i * GOLDEN;
    state[i * 4] = center[0] + r * Math.cos(a);
    state[i * 4 + 1] = center[1] + r * Math.sin(a);
    state[i * 4 + 2] = 0;
    state[i * 4 + 3] = 0;
  }
  return state;
}

/**
 * Incident-edge count per node (both endpoints of every undirected edge).
 *
 * Drives the spring split in the integrate shader: `ForceGraph` precomputes
 * `bias = deg_other / (deg_u + deg_v)`. The link strength itself is global
 * (`spring_strength * alpha`); there is no per-edge `1 / min(degree)` divisor.
 */
export function nodeDegrees(
  edges: ArrayLike<number>,
  nodeCount: number,
): Uint32Array {
  const degree = new Uint32Array(nodeCount);
  for (let e = 0; e < edges.length; e += 2) {
    degree[edges[e]]++;
    degree[edges[e + 1]]++;
  }
  return degree;
}

/**
 * CSR neighbor list from an undirected edge array (`[a, b, c, d, ...]`
 * meaning edges a-b and c-d).
 *
 * Each undirected edge contributes one directed slot at both endpoints, so
 * `offsets[i]..offsets[i + 1]` is node i's neighborhood in `nbr`. The
 * returned `nbrW` tiles that list into a texture-sized grid.
 */
export function csrNeighbors(
  edges: ArrayLike<number>,
  nodeCount: number,
): { offsets: Int32Array; nbr: Float32Array; nbrW: number } {
  const offsets = new Int32Array(nodeCount + 1);
  for (let e = 0; e < edges.length; e += 2) {
    offsets[edges[e] + 1]++;
    offsets[edges[e + 1] + 1]++;
  }
  for (let i = 1; i <= nodeCount; i++) offsets[i] += offsets[i - 1];

  const directed = edges.length * 2;
  const nbr = new Float32Array(directed);
  // Prefix-sum copy: a mutable cursor per node, advanced as slots fill.
  const cursor = offsets.slice(0, nodeCount);
  for (let e = 0; e < edges.length; e += 2) {
    nbr[cursor[edges[e]]++] = edges[e + 1];
    nbr[cursor[edges[e + 1]]++] = edges[e];
  }

  const nbrW = Math.ceil(Math.sqrt(Math.max(directed, 1)));
  return { offsets, nbr, nbrW };
}
