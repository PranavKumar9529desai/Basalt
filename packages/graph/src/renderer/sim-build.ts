// Pure build math for the GPU force simulation — no WebGL, so every number is
// testable headlessly. Mirrors the CPU engine's setup (`ForceGraph::new` +
// `LayoutGraph`): the same neighbour/ring seed, the same degree-driven spring
// split, the same CSR neighbour layout.

/** Golden angle is no longer used; the seed is Obsidian's neighbour/ring one. */

/**
 * Initial per-node state: Obsidian's graph-view seed (`entry.js` `setData`).
 *
 * A node with already-placed neighbours starts at their mean plus a square
 * jitter of `sqrt(60 * n * 60)`. A node with none starts on a ring at
 * `sqrt(60 * n * 60 / pi)` for a cold open. The LCG is explicit so this matches
 * `ForceGraph::seed_positions` exactly.
 *
 * Returns `count` RGBA tuples — `(x, y, vx, vy)` — that `GraphSim` uploads as
 * the position/velocity state texture.
 */
export function obsidianSeed(
  count: number,
  edges: ArrayLike<number>,
  center: [number, number] = [0, 0],
): Float32Array {
  const state = new Float32Array(count * 4);
  if (count === 0) return state;

  const neighbours: number[][] = Array.from({ length: count }, () => []);
  for (let e = 0; e < edges.length; e += 2) {
    const u = edges[e];
    const v = edges[e + 1];
    if (u < count && v < count) {
      neighbours[u].push(v);
      neighbours[v].push(u);
    }
  }

  const placed = new Uint8Array(count);
  let seed = 0x9e3779b9;
  const rand = (): number => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return (seed >>> 8) / 16_777_216;
  };

  const square = 60 * count * 60;
  const jitter = Math.sqrt(square);
  const ring = Math.sqrt(square / Math.PI);

  for (let i = 0; i < count; i++) {
    let sumX = 0;
    let sumY = 0;
    let related = 0;
    for (const j of neighbours[i]) {
      if (placed[j]) {
        sumX += state[j * 4];
        sumY += state[j * 4 + 1];
        related++;
      }
    }
    let x: number;
    let y: number;
    if (related > 0) {
      const inv = 1 / related;
      x = sumX * inv + (rand() - 0.5) * jitter;
      y = sumY * inv + (rand() - 0.5) * jitter;
    } else {
      const angle = 2 * Math.PI * rand();
      const radius = Math.sqrt(rand()) * ring;
      x = radius * Math.cos(angle);
      y = radius * Math.sin(angle);
    }
    state[i * 4] = center[0] + x;
    state[i * 4 + 1] = center[1] + y;
    placed[i] = 1;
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
