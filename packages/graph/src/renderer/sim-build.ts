// Pure build math for the GPU force simulation (ADR-036). Extracted from
// `GraphSim`'s constructor so the numbers are testable headlessly — they
// used to be interleaved with GL texture/FBO/VAO allocation, where no test
// could reach them.
//
// Everything here is `Float32Array`/`Int32Array` arithmetic with no WebGL
// dependency; the force kernels stay in the shaders.

/** Golden angle, matching the WASM/CPU sim's initial scatter (T5 parity). */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Initial per-node state: golden-angle spiral scatter, zero velocity.
 *
 * Returns `count` RGBA tuples — `(x, y, vx, vy)` — that `GraphSim` uploads
 * as the position/velocity state texture. Node 0 sits one step out and
 * successive nodes spiral further with radius `20 * sqrt(i + 1)`, the same
 * layout family the WASM sim seeds so GPU and CPU runs start comparable.
 */
export function goldenSpiralSeed(
  count: number,
  center: [number, number],
): Float32Array {
  const state = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = 20 * Math.sqrt(i + 1);
    const a = i * GOLDEN;
    state[i * 4] = center[0] + r * Math.cos(a);
    state[i * 4 + 1] = center[1] + r * Math.sin(a);
    state[i * 4 + 2] = 0;
    state[i * 4 + 3] = 0;
  }
  return state;
}

/**
 * Per-node masses: `1 + incident edge count`. An isolated node therefore
 * weighs 1 and a hub weighs `1 + degree`, matching the WASM sim's mass model
 * so layouts stay comparable across the two engines.
 */
export function nodeMasses(
  edges: ArrayLike<number>,
  nodeCount: number,
): Float32Array {
  const degree = nodeDegrees(edges, nodeCount);
  const masses = new Float32Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) masses[i] = 1 + degree[i];
  return masses;
}

/**
 * CSR neighbor list from an undirected edge array (`[a, b, c, d, ...]`
 * meaning edges a-b and c-d).
 *
 * Each undirected edge contributes one directed slot at both endpoints, so
 * `offsets[i]..offsets[i + 1]` is node i's neighborhood in `nbr`. The
 * returned `nbrW`/`nbrH` tile that list into a texture-sized grid
 * (square-ish, same rounding the texture upload path uses).
 */
export function csrNeighbors(
  edges: ArrayLike<number>,
  nodeCount: number,
): { offsets: Int32Array; nbr: Float32Array; nbrW: number; nbrH: number } {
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
  const nbrH = Math.ceil(directed / nbrW);
  return { offsets, nbr, nbrW, nbrH };
}

/** Incident-edge count per node (both endpoints of every edge). */
function nodeDegrees(edges: ArrayLike<number>, nodeCount: number): Uint32Array {
  const degree = new Uint32Array(nodeCount);
  for (let e = 0; e < edges.length; e += 2) {
    degree[edges[e]]++;
    degree[edges[e + 1]]++;
  }
  return degree;
}
