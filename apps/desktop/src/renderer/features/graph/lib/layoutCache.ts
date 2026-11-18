//! Node-position store for the force sim.
//!
//! The GPU sim converges on a fixed *step* count (alpha decays by ALPHA_DECAY
//! per step until it crosses STOP_ALPHA), so a cold layout costs ~255 steps no
//! matter how fast the machine is. Re-deriving it on every open is the cost this
//! store exists to avoid.
//!
//! Two keys describe a layout, and they answer different questions:
//!
//! - `topology` — the full-graph node set and the undirected edge set.
//!   Positions settled under this topology are a valid warm start for any
//!   visible subset and any force params.
//! - `key` — the topology plus the subset controls (query, local scope, display
//!   gates) and the force params. Only positions settled for this exact view
//!   may skip convergence and open at `settled`.
//!
//! Both hashes are **order-independent**: the snapshot's node/edge ordering is
//! not part of the layout (Rust appends tag and unresolved nodes in hash-map
//! order), so hashing raw array order made the cache miss on every launch.
//!
//! Positions are addressed by vault path and pruned against the current
//! full-graph path set on every load and save. A single global map used to
//! accumulate entries from every vault ever opened — 26k foreign positions
//! against a 1.3k-note vault — and those stale coordinates were then replayed
//! as the seed. Anything outside the current vault is dropped.

// v6: the force model changed again (d3 link bias, alpha-scaled collision,
// center position shift, velocity decay). `FORCE_MODEL_VERSION` is part of both
// keys, so a force-law change invalidates exact-view layouts and topology seeds.
// v4: the near-field denominator became sqrt(900 * d^2) (d3's distanceMin cap).
// v5: per-node centre attraction, retain-.6 damping, constant collision, and the
// neighbour/ring seed. Pre-v5 positions are discarded.
const STORAGE_KEY = "basalt_graph_layout:v6";
const LEGACY_STORAGE_KEYS = [
  "basalt_graph_layout:v5",
  "basalt_graph_layout:v4",
  "basalt_graph_layout:v3",
  "basalt_graph_layout:v2",
  "basalt_graph_layout:v1",
];
const FORMAT_VERSION = 6;
/** Bump whenever a force law changes; positions from another model are invalid. */
const FORCE_MODEL_VERSION = 5;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const ID_SEPARATOR = "\u0001";

/**
 * Upper bound of the packed edge pair: `u * PAIR_SHIFT + v` must stay below
 * 2^53, so node indices are capped at 2^26 (67M) — orders of magnitude above
 * the largest vault the graph targets.
 */
const PAIR_SHIFT = 2 ** 26;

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
  forces: LayoutForces;
}

export interface LayoutForces {
  repulsion: number;
  springLength: number;
  springStrength: number;
  gravity: number;
}

/** A settled layout: positions addressed by vault path. */
export interface StoredLayout {
  /** View key the positions were settled for. */
  key: string;
  /** Topology key the positions were settled under. */
  topology: string;
  /** Absolute vault root the positions belong to. */
  vault: string;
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

/** Fold a non-negative integer (up to 2^53) into the running hash. Callers
 *  supply values in a canonical order, so the hash is order-independent. */
function hashNumber(hash: number, value: number): number {
  let h = hash ^ (value >>> 0);
  h = Math.imul(h, FNV_PRIME);
  h ^= Math.floor(value / 4294967296) >>> 0;
  h = Math.imul(h, FNV_PRIME);
  return h >>> 0;
}

function bits(values: readonly boolean[]): string {
  let out = "";
  for (const value of values) out += value ? "1" : "0";
  return out;
}

/**
 * Undirected edges as (rank, rank) pairs, packed into one number so the native
 * `Float64Array` sort can order them without a comparator.
 *
 * Ranks come from each node's position in the **path-sorted** order, not from
 * the snapshot's indices: the layout identity is the path graph, so renumbering
 * nodes must not change the key. The pair is normalised (`min` first) because
 * springs are undirected.
 */
function packedPairs(rank: Uint32Array, edges: Uint32Array): Float64Array {
  const count = edges.length >> 1;
  const pairs = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const u = edges[i * 2];
    const v = edges[i * 2 + 1];
    let ru = u < rank.length ? rank[u] : rank.length + u;
    let rv = v < rank.length ? rank[v] : rank.length + v;
    if (ru > rv) {
      const swap = ru;
      ru = rv;
      rv = swap;
    }
    pairs[i] = ru * PAIR_SHIFT + rv;
  }
  return pairs;
}

function hashGraph(paths: readonly string[], edges: Uint32Array, tag: string): string {
  let hash = hashString(FNV_OFFSET, tag);
  hash = hashNumber(hash, paths.length);
  hash = hashNumber(hash, edges.length >> 1);
  // Node identity, not node order: the store is looked up by path, and the
  // snapshot's ordering changes between processes. Ties between duplicate
  // paths (a folder and a tag of the same name) keep their snapshot order.
  const order = new Uint32Array(paths.length);
  for (let i = 0; i < order.length; i++) order[i] = i;
  order.sort((a, b) => {
    const pa = paths[a];
    const pb = paths[b];
    return pa < pb ? -1 : pa > pb ? 1 : a - b;
  });
  const rank = new Uint32Array(paths.length);
  for (let i = 0; i < order.length; i++) {
    rank[order[i]] = i;
    hash = hashString(hash, paths[order[i]]);
    hash = hashNumber(hash, 0x1f);
  }
  const pairs = packedPairs(rank, edges);
  pairs.sort();
  for (let i = 0; i < pairs.length; i++) hash = hashNumber(hash, pairs[i]);
  return hash.toString(16);
}

/**
 * Signature of the visible view a layout was settled for: the edge set (springs
 * are what the layout equilibrates), node identity, the subset controls, and
 * the force params. Order-independent by construction.
 */
export function layoutKey(
  paths: readonly string[],
  edges: Uint32Array,
  signature: LayoutSignature,
): string {
  const { scope, filters, forces } = signature;
  // The local root only matters in local mode; a non-local graph must not
  // change its layout key when the active note changes.
  const root = scope.local ? (scope.root ?? "") : "";
  const tag = [
    "view",
    FORMAT_VERSION,
    FORCE_MODEL_VERSION,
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
    root,
    scope.depth,
    forces.repulsion,
    forces.springLength,
    forces.springStrength,
    forces.gravity,
  ].join(ID_SEPARATOR);
  return hashGraph(paths, edges, tag);
}

/**
 * Full-graph identity a set of positions was settled under: which nodes exist
 * and which are linked. Force params deliberately stay out — the same graph
 * under different forces is a valid warm start, and a force edit must not
 * discard the layout. The force **model** version stays in: positions settled
 * under another law are not a valid seed. The view key carries the params.
 */
export function topologyKey(paths: readonly string[], edges: Uint32Array): string {
  return hashGraph(
    paths,
    edges,
    ["topo", FORMAT_VERSION, FORCE_MODEL_VERSION].join(ID_SEPARATOR),
  );
}

/** Parse one stored entry. Returns `null` when it is corrupt or from another
 *  format version. */
function parseLayout(raw: string): StoredLayout | null {
  const entry = JSON.parse(raw) as {
    v?: unknown;
    key?: unknown;
    topology?: unknown;
    vault?: unknown;
    ids?: unknown;
    p?: unknown;
  };
  if (entry.v !== FORMAT_VERSION || typeof entry.key !== "string") return null;
  if (typeof entry.topology !== "string" || typeof entry.vault !== "string") return null;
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
  return { key: entry.key, topology: entry.topology, vault: entry.vault, index, positions };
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

/** Keep only the entries the current vault still contains, preserving order. */
function pruneToPaths(layout: StoredLayout, allowed: ReadonlySet<string>): StoredLayout | null {
  if (layout.index.size === allowed.size) {
    let all = true;
    for (const path of layout.index.keys()) {
      if (!allowed.has(path)) {
        all = false;
        break;
      }
    }
    if (all) return layout;
  }

  const keptIds: string[] = [];
  for (const path of layout.index.keys()) {
    if (allowed.has(path)) keptIds.push(path);
  }
  if (keptIds.length === 0) return null;

  const positions = new Float32Array(keptIds.length * 2);
  const index = new Map<string, number>();
  for (let slot = 0; slot < keptIds.length; slot++) {
    const path = keptIds[slot];
    index.set(path, slot);
    const at = layout.index.get(path)!;
    positions[slot * 2] = layout.positions[at * 2];
    positions[slot * 2 + 1] = layout.positions[at * 2 + 1];
  }
  return { ...layout, index, positions };
}

/**
 * Read the stored layout for `vault`. Returns `null` when absent, corrupt, from
 * another format version, written for a different vault, or empty after
 * pruning against `allowedPaths`. The caller then settles normally, which is
 * always safe.
 */
export function loadLayout(
  vault: string,
  allowedPaths?: ReadonlySet<string>,
): StoredLayout | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== memoRaw) {
      memoRaw = raw;
      memoLayout = raw === null ? null : parseLayout(raw);
    }
    const stored = memoLayout;
    if (!stored || stored.vault !== vault) return null;
    return allowedPaths ? pruneToPaths(stored, allowedPaths) : stored;
  } catch {
    return null;
  }
}

/** Upper bound on remembered positions (≈ 2.5× the largest vault we target). */
const MAX_ENTRIES = 60000;

export interface LayoutSave {
  /** View key the positions were settled for. */
  key: string;
  /** Topology key the positions were settled under. */
  topology: string;
  /** Absolute vault root. */
  vault: string;
  /** Positions of the subset that just settled. */
  entries: Map<string, [number, number]>;
  /** Current full-graph paths; any stored position outside this set is dropped. */
  allowedPaths?: ReadonlySet<string>;
}

/**
 * Persist `entries` as the layout for `key`, merged with whatever was already
 * stored **for this vault and the same topology**. Nodes outside the current
 * subset keep their remembered position, so hiding a filter and showing it
 * again can resume from them. A different topology replaces the entry
 * wholesale: positions settled on another graph shape must never seed this one.
 * Silent no-op when storage is full or disabled — the store is an
 * optimization, never a correctness requirement.
 */
export function saveLayout(save: LayoutSave): void {
  if (save.entries.size === 0) return;
  try {
    const merged = new Map<string, [number, number]>();
    const previous = loadLayout(save.vault, save.allowedPaths);
    if (previous && previous.topology === save.topology) {
      for (const [path, slot] of previous.index) {
        merged.set(path, [previous.positions[slot * 2], previous.positions[slot * 2 + 1]]);
      }
    }
    for (const [path, position] of save.entries) {
      if (save.allowedPaths && !save.allowedPaths.has(path)) continue;
      merged.set(path, position);
    }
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
        key: save.key,
        topology: save.topology,
        vault: save.vault,
        ids: ids.join(ID_SEPARATOR),
        p: toBase64(new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength)),
      }),
    );
    // The new format supersedes the old entries; drop them so their stale
    // positions cannot outlive the migration.
    for (const legacy of LEGACY_STORAGE_KEYS) localStorage.removeItem(legacy);
  } catch {
    // Quota exceeded or storage disabled: drop the entry so a stale layout can
    // never be read back later.
    clearLayout();
  }
}

/** Drop the stored layout (and the legacy entries). */
export function clearLayout(): void {
  invalidateMemo();
  try {
    localStorage.removeItem(STORAGE_KEY);
    for (const legacy of LEGACY_STORAGE_KEYS) localStorage.removeItem(legacy);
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
