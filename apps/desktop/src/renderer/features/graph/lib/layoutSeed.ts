//! Seed a sim build from the stored layout.
//!
//! Rebuilds happen for reasons that are not "the graph is new": a filter
//! toggle, a file edit, an indexing run. In all of them the previous positions
//! are still the best starting point, so the subset is seeded from the store and
//! only the nodes that genuinely have no place yet are filled in — at the
//! centroid of their known neighbours, which is where the springs would pull
//! them anyway. `coverage` then tells the caller what it has: a complete layout
//! for this exact graph (start settled, zero steps), or a partial one that must
//! cool all the way down like any other cold build — seeding only saves the
//! layout from being thrown away, it does not shorten convergence.
//!
//! A bounded top-up is deliberately NOT offered: stopping at a low `alpha`
//! freezes a half-relaxed cloud, and the result is indistinguishable from a
//! layout that never ran. Convergence is budgeted in steps, not in frames.

import type { StoredLayout } from "./layoutCache";

/** Below this share of positioned nodes, a cold settle is cheaper than patching. */
const MIN_COVERAGE = 0.5;

export interface LayoutSeed {
  /** Interleaved `[x0, y0, …]` for the subset, in subset order. */
  positions: Float32Array;
  /** Share of subset nodes that came from the store (0..1). */
  coverage: number;
}

export interface LayoutTrust {
  /** Seed to build the sim from, or null to start from the reference spiral. */
  seed: StoredLayout | null;
  /** True when the seed IS this view's settled layout — build with zero steps. */
  settledAlready: boolean;
}

/**
 * Decide whether stored positions may seed this build.
 *
 * Fail-closed: positions are only reused when they were settled under the same
 * **topology** (full-graph nodes + edges + forces). A partial merge of
 * positions from a different topology is what replayed a stretched, half-
 * relaxed layout on every open. With a topology match the positions are a
 * valid warm start for any subset of that graph; without one they are ignored
 * and the reference seed is used. Only an exact view match starts settled.
 */
export function trustStoredLayout(
  stored: StoredLayout | null,
  topologyKey: string,
  viewKey: string,
  seeded: LayoutSeed | null,
): LayoutTrust {
  const topologyMatches = stored !== null && stored.topology === topologyKey;
  if (!topologyMatches) return { seed: null, settledAlready: false };
  return {
    seed: stored,
    settledAlready: stored.key === viewKey && seeded?.coverage === 1,
  };
}

/**
 * Build a seed for `map` (subset slot → full-graph node index). Returns `null`
 * when too little of the subset is positioned for a seed to be worth it.
 */
export function buildLayoutSeed(
  map: readonly number[],
  paths: readonly string[],
  adj: readonly number[][],
  stored: StoredLayout | null,
): LayoutSeed | null {
  if (!stored || map.length === 0) return null;

  const positions = new Float32Array(map.length * 2);
  const known = new Uint8Array(map.length);
  let knownCount = 0;

  for (let slot = 0; slot < map.length; slot++) {
    const full = map[slot];
    const path = paths[full];
    if (path === undefined) continue;
    const at = stored.index.get(path);
    if (at === undefined) continue;
    positions[slot * 2] = stored.positions[at * 2];
    positions[slot * 2 + 1] = stored.positions[at * 2 + 1];
    known[slot] = 1;
    knownCount++;
  }

  const coverage = knownCount / map.length;
  if (coverage < MIN_COVERAGE) return null;

  // Unplaced nodes start where their already-placed neighbours are, so the
  // top-up relaxes a locally plausible graph instead of dragging a fresh node
  // across the map.
  for (let slot = 0; slot < map.length; slot++) {
    if (known[slot]) continue;
    const neighbours = adj[map[slot]] ?? [];
    let sumX = 0;
    let sumY = 0;
    let seen = 0;
    for (const neighbour of neighbours) {
      const path = paths[neighbour];
      if (path === undefined) continue;
      const at = stored.index.get(path);
      if (at === undefined) continue;
      sumX += stored.positions[at * 2];
      sumY += stored.positions[at * 2 + 1];
      seen++;
    }
    // No placed neighbour (isolated new note): park it at the origin and let
    // the top-up separate it from whatever else lands there.
    positions[slot * 2] = seen > 0 ? sumX / seen : 0;
    positions[slot * 2 + 1] = seen > 0 ? sumY / seen : 0;
  }

  return { positions, coverage };
}
