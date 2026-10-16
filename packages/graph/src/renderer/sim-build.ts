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
 * Neighbor-centroid graph seed: connected leaves are placed immediately
 * adjacent to their parent hub, matching Obsidian's recovered layout logic.
 *
 * Hubs (like #excalidraw and DSA) are placed in the central core; all
 * connected leaves start within 20-45px of their neighbor centroid so the
 * simulation relaxes them into clean radial dandelions without crossing
 * the canvas. Unconnected orphan nodes are distributed on the outer
 * circular perimeter.
 */
export function graphSeed(
  count: number,
  edges: ArrayLike<number>,
  center: [number, number],
): Float32Array {
  const state = new Float32Array(count * 4);
  if (count === 0) return state;

  const adj: number[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < edges.length; i += 2) {
    const u = edges[i];
    const v = edges[i + 1];
    if (u < count && v < count) {
      adj[u].push(v);
      adj[v].push(u);
    }
  }

  let rng = 1234567;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  const placed = new Uint8Array(count);
  const R_outer = Math.max(260, 22 * Math.sqrt(count));

  const order = Array.from({ length: count }, (_, i) => i);
  order.sort((a, b) => adj[b].length - adj[a].length);

  let hubAngle = 0;
  for (const root of order) {
    if (placed[root] || adj[root].length === 0) continue;

    const hubDist = (adj[root].length > 8 ? 75 : 150) + (rand() - 0.5) * 40;
    state[root * 4] = center[0] + hubDist * Math.cos(hubAngle);
    state[root * 4 + 1] = center[1] + hubDist * Math.sin(hubAngle);
    placed[root] = 1;
    hubAngle += 2.399963;

    const queue = [root];
    while (queue.length > 0) {
      const u = queue.shift()!;
      for (const v of adj[u]) {
        if (!placed[v]) {
          let sx = 0;
          let sy = 0;
          let placedCount = 0;
          for (const nbr of adj[v]) {
            if (placed[nbr]) {
              sx += state[nbr * 4];
              sy += state[nbr * 4 + 1];
              placedCount++;
            }
          }
          const jitterR = 20 + rand() * 25;
          const jitterA = rand() * Math.PI * 2;
          state[v * 4] = (sx / placedCount) + jitterR * Math.cos(jitterA);
          state[v * 4 + 1] = (sy / placedCount) + jitterR * Math.sin(jitterA);
          placed[v] = 1;
          queue.push(v);
        }
      }
    }
  }

  const orphanIndices: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!placed[i]) orphanIndices.push(i);
  }
  const orphanCount = orphanIndices.length;
  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  for (let idx = 0; idx < orphanCount; idx++) {
    const i = orphanIndices[idx];
    const frac = (idx + 1) / Math.max(1, orphanCount);
    const r = Math.sqrt(frac) * R_outer;
    const theta = idx * GOLDEN_ANGLE;
    state[i * 4] = center[0] + r * Math.cos(theta);
    state[i * 4 + 1] = center[1] + r * Math.sin(theta);
    placed[i] = 1;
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
