//! Node-position store for the force sim — one entry per settled layout.
//!
//! The GPU sim converges on a fixed *step* count (alpha decays by ALPHA_DECAY
//! per step until it crosses STOP_ALPHA), so a cold layout costs ~255 steps no
//! matter how fast the machine is. The layout is also a *continuous* thing: a
//! filter toggle, a file edit, or an indexing run changes which nodes are
//! visible, and before this store existed every one of those changes threw the
//! whole layout away and re-converged from the seed spiral (`sim.build` resets
//! alpha to 1), which is tens of seconds at 25k.
//!
//! So positions are keyed by **node identity** (vault path), not by a
//! whole-graph hash: a node that was placed keeps its place across rebuilds.
//! The store also carries the topology key of the layout it came from, so the
//! caller can tell "same graph" (start settled, zero steps) from "graph grew or
//! changed" (seed the survivors, top up with a bounded number of steps).

const STORAGE_KEY = "basalt_graph_layout:v2";
const FORMAT_VERSION = 2;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const ID_SEPARATOR = "\u0001";

/** Everything except the snapshot that changes the layout the sim settles on. */
export interface LayoutSignature {
  /** Note-name/tag query that decides the visible subset. */
  query: string;
  /** Local-graph narrowing. */
  scope: {
    local: boolean;
    root: string | null;
    depth: number;
    forelinks: boolean;
    backlinks: boolean;
    interlinks: boolean;
  };
  /** Orphan/tag/folder/attachment gates. */
  filters: {
    orphans: boolean;
    tags: boolean;
    folders: boolean;
    attachments: boolean;
    hideUnresolved: boolean;
  };
  /** Force params; a different spring or repulsion settles somewhere else. */
  forces: {
    repulsion: number;
    springLength: number;
    springStrength: number;
    gravity: number;
  };
}

/** A settled layout: positions addressed by vault path. */
export interface StoredLayout {
  /** Topology + controls signature the positions were settled for. */
  key: string;
  /** Path → slot in `positions`. */
  index: Map<string, number>;
  /** Interleaved `[x0, y0, x1, y1, …]` per slot. */
  positions: Float32Array;
}

function hashString(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

function hashBytes(hash: number, bytes: Uint8Array): number {
  let h = hash;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

function bits(values: readonly boolean[]): string {
  let out = "";
  for (const value of values) out += value ? "1" : "0";
  return out;
}

/**
 * Signature of the graph state a layout was settled for: the edge set (springs
 * are what the layout equilibrates), node identity + ordering (positions are
 * index-addressed), the subset controls, and the force params. Listed field by
 * field rather than `JSON.stringify` so key stability never depends on object
 * literal order.
 */
export function layoutKey(
  paths: readonly string[],
  edges: Uint32Array,
  signature: LayoutSignature,
): string {
  const { scope, filters, forces } = signature;
  const shape = [
    FORMAT_VERSION,
    paths.length,
    edges.length,
    signature.query,
    bits([
      scope.local,
      scope.forelinks,
      scope.backlinks,
      scope.interlinks,
      filters.orphans,
      filters.tags,
      filters.folders,
      filters.attachments,
      filters.hideUnresolved,
    ]),
    scope.root ?? "",
    scope.depth,
    forces.repulsion,
    forces.springLength,
    forces.springStrength,
    forces.gravity,
  ].join(ID_SEPARATOR);

  let hash = hashString(FNV_OFFSET, shape);
  for (let i = 0; i < paths.length; i++) hash = hashString(hash, paths[i]);
  return hashBytes(hash, new Uint8Array(edges.buffer, edges.byteOffset, edges.byteLength))
    .toString(16);
}

/** Parse one stored entry. Returns `null` when it is corrupt or from another
 *  format version. */
function parseLayout(raw: string): StoredLayout | null {
  const entry = JSON.parse(raw) as {
    v?: unknown;
    key?: unknown;
    ids?: unknown;
    p?: unknown;
  };
  if (entry.v !== FORMAT_VERSION || typeof entry.key !== "string") return null;
  if (typeof entry.ids !== "string" || typeof entry.p !== "string") return null;

  const ids = entry.ids.length > 0 ? entry.ids.split(ID_SEPARATOR) : [];
  const bytes = fromBase64(entry.p);
  if (ids.length === 0 || bytes.byteLength !== ids.length * 2 * 4) return null;

  const positions = new Float32Array(bytes.buffer, 0, ids.length * 2);
  for (let i = 0; i < positions.length; i++) {
    if (!Number.isFinite(positions[i])) return null;
  }

  const index = new Map<string, number>();
  for (let slot = 0; slot < ids.length; slot++) index.set(ids[slot], slot);
  return { key: entry.key, index, positions };
}

// Rebuilds run on every filter keystroke (120 ms debounce) and each one asks
// for the layout, so decoding a ~1 MB entry each time is pure jank. The raw
// string is the cache key: an out-of-band write still invalidates, and the
// returned object is shared, so callers must treat it as read-only.
let memoRaw: string | null = null;
let memoLayout: StoredLayout | null = null;

function invalidateMemo(): void {
  memoRaw = null;
  memoLayout = null;
}

/**
 * Read the stored layout. Returns `null` when absent, corrupt, or from another
 * format version — the caller then settles normally, which is always safe.
 */
export function loadLayout(): StoredLayout | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === memoRaw) return memoLayout;
    memoRaw = raw;
    memoLayout = raw === null ? null : parseLayout(raw);
    return memoLayout;
  } catch {
    return null;
  }
}

/** Upper bound on remembered positions (≈ 2.5× the largest vault we target). */
const MAX_ENTRIES = 60000;

/**
 * Persist `entries` (vault path → position) as the layout for `key`, merged with
 * whatever was already stored. Nodes outside this subset keep their remembered
 * position, so hiding a filter and showing it again restores the layout instead
 * of re-seeding it. Silent no-op when storage is full or disabled — the store is
 * an optimization, never a correctness requirement.
 */
export function saveLayout(key: string, entries: Map<string, [number, number]>): void {
  if (entries.size === 0) return;
  try {
    const merged = new Map<string, [number, number]>();
    const previous = loadLayout();
    if (previous) {
      for (const [path, slot] of previous.index) {
        merged.set(path, [previous.positions[slot * 2], previous.positions[slot * 2 + 1]]);
      }
    }
    for (const [path, position] of entries) merged.set(path, position);
    if (merged.size > MAX_ENTRIES) {
      // Drop the oldest insertions (Map preserves order) rather than grow forever.
      const excess = merged.size - MAX_ENTRIES;
      let dropped = 0;
      for (const path of merged.keys()) {
        if (dropped++ >= excess) break;
        merged.delete(path);
      }
    }

    const ids: string[] = [];
    const positions = new Float32Array(merged.size * 2);
    let slot = 0;
    for (const [path, [x, y]] of merged) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      ids.push(path);
      positions[slot * 2] = x;
      positions[slot * 2 + 1] = y;
      slot++;
    }
    if (slot === 0) return;

    const floats = positions.subarray(0, slot * 2);
    invalidateMemo();
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: FORMAT_VERSION,
        key,
        ids: ids.join(ID_SEPARATOR),
        p: toBase64(new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength)),
      }),
    );
  } catch {
    // Quota exceeded or storage disabled: drop the entry so a stale layout can
    // never be read back later.
    clearLayout();
  }
}

/** Drop the stored layout (and the previous format's whole-graph entry). */
export function clearLayout(): void {
  invalidateMemo();
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem("basalt_graph_layout:v1");
  } catch {
    /* storage unavailable */
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000; // keeps String.fromCharCode below the argument limit
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
