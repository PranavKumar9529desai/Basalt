import { dirname } from "@workspace/utils";
import type { SubpathWasmExports } from "@workspace/editor/types";
import {
  columnsFromFlatNodes,
  decodeTreeColumns,
  nodeFromColumns,
} from "./binaryTree";
import type {
  FlatTreeNode,
  LinkTarget,
  TreeDecodeError,
  VaultTreeColumns,
} from "../types";

/**
 * Highest rank that still spells the whole vault path
 * (`LinkRank::PathWithoutExtension`). Name and tail ranks cannot answer a
 * vault-root (`/…`) or source-relative (`./`, `../`) lookup.
 */
const EXACT_PATH_MAX_RANK = 1;

/**
 * One canonical link lookup, decoded from the Rust rules in
 * `basalt_types::link_key` through the WASM seam.
 */
export interface LinkLookup {
  /** Case-preserving canonical target text (alias/anchor dropped). */
  text: string;
  /** Lowercase lookup key the tree's `linkKeys` are indexed by. */
  key: string;
  /** What the link selects: the source note, an exact path, or a bare key. */
  scope: "source" | "exact" | "key";
  /** Case-preserving path the link names (source note for `source`). */
  path: string;
}

/** The canonical link rules the tree index consumes. Implemented once in
 *  Rust and installed at boot; this interface is only the seam. */
export interface LinkKeyRules {
  lookup(raw: string, sourcePath?: string): LinkLookup | null;
  compare(
    sourcePath: string,
    a: { path: string; rank: number },
    b: { path: string; rank: number },
  ): number;
}

export type LinkKeyRulesProvider = () => LinkKeyRules | null;
export type LinkKeyRulesSource =
  | LinkKeyRules
  | LinkKeyRulesProvider
  | null
  | undefined;

export function linkKeyRulesProvider(
  source?: LinkKeyRulesSource,
): LinkKeyRulesProvider {
  if (!source) return () => null;
  if (typeof source === "function") return source;
  return () => source;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface WasmBuffer {
  ptr: number;
  len: number;
}

function writeInput(ex: SubpathWasmExports, text: string): WasmBuffer | null {
  const bytes = encoder.encode(text);
  const ptr = ex.fm_alloc(bytes.length);
  if (ptr === 0) return null;
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function writeSelector(ex: SubpathWasmExports, text: string): WasmBuffer | null {
  const bytes = encoder.encode(text);
  const ptr = ex.wl_alloc_selector(bytes.length);
  if (ptr === 0) return null;
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function readResult<T>(ex: SubpathWasmExports): T | null {
  const len = ex.fm_len();
  if (!len) return null;
  // Re-read the buffer: the wasm call may have grown memory.
  return JSON.parse(
    decoder.decode(new Uint8Array(ex.memory.buffer, ex.fm_ptr(), len)),
  ) as T;
}

/**
 * Marshal the canonical link rules out of the editor WASM artifact. Every rule
 * (normalization, scoping, relative paths, candidate ordering) stays in Rust;
 * this adapter only moves strings across the C ABI.
 */
export function createLinkKeyRules(ex: SubpathWasmExports): LinkKeyRules {
  // A trapped instance is unusable: short-circuit until a successful WASM
  // (re)init installs a fresh adapter, instead of throwing a RuntimeError out
  // of every findLinkTarget caller.
  let broken = false;
  const guard = <T>(fallback: T, run: () => T): T => {
    if (broken) return fallback;
    try {
      return run();
    } catch (err) {
      broken = true;
      console.error("[link-rules] WASM call failed:", err);
      return fallback;
    }
  };
  return {
    lookup(raw, sourcePath) {
      return guard<LinkLookup | null>(null, () => {
        const input = writeInput(ex, raw);
        if (!input) return null;
        const source = writeSelector(ex, sourcePath ?? "");
        if (!source) return null;
        const len = ex.wl_link_lookup(input.ptr, input.len, source.ptr, source.len);
        return len > 0 ? readResult<LinkLookup>(ex) : null;
      });
    },
    compare(sourcePath, a, b) {
      return guard(0, () => {
        const input = writeInput(ex, sourcePath);
        if (!input) return 0;
        const selector = writeSelector(
          ex,
          JSON.stringify([a.path, a.rank, b.path, b.rank]),
        );
        if (!selector) return 0;
        const len = ex.wl_compare_candidates(
          input.ptr,
          input.len,
          selector.ptr,
          selector.len,
        );
        return len > 0 ? (readResult<number>(ex) ?? 0) : 0;
      });
    },
  };
}

export type TreeIndexDecodeResult =
  | { readonly ok: true; readonly index: VaultTreeIndex }
  | { readonly ok: false; readonly error: TreeDecodeError };

const EMPTY_COLUMNS = columnsFromFlatNodes([]);

/** Lazy ReadonlyMap view over the columnar path index. */
class PathNodeMap implements ReadonlyMap<string, FlatTreeNode> {
  constructor(private readonly owner: VaultTreeIndex) {}

  get size(): number {
    return this.owner.columns.byPath.size;
  }

  get(path: string): FlatTreeNode | undefined {
    const row = this.owner.columns.byPath.get(path);
    return row === undefined ? undefined : this.owner.nodeAt(row);
  }

  has(path: string): boolean {
    return this.owner.columns.byPath.has(path);
  }

  *entries(): MapIterator<[string, FlatTreeNode]> {
    for (const [path, row] of this.owner.columns.byPath) {
      yield [path, this.owner.nodeAt(row)];
    }
  }

  keys(): MapIterator<string> {
    return this.owner.columns.byPath.keys();
  }

  *values(): MapIterator<FlatTreeNode> {
    for (const row of this.owner.columns.byPath.values()) {
      yield this.owner.nodeAt(row);
    }
  }

  forEach(
    callbackfn: (
      value: FlatTreeNode,
      key: string,
      map: ReadonlyMap<string, FlatTreeNode>,
    ) => void,
    thisArg?: unknown,
  ): void {
    for (const [path, row] of this.owner.columns.byPath) {
      callbackfn.call(thisArg, this.owner.nodeAt(row), path, this);
    }
  }

  [Symbol.iterator](): MapIterator<[string, FlatTreeNode]> {
    return this.entries();
  }
}

/**
 * Versioned, immutable columnar read model over one Rust-sorted vault tree.
 *
 * Columns, path map and separate row/rank link lookups arrive from the direct
 * BTRE decoder without wrapper inflation. `FlatTreeNode` objects are
 * materialized lazily on demand for consumers still on the legacy shape;
 * metadata patches publish a new version that shares every unchanged column
 * array and map, while the previous snapshot stays untouched.
 */
export class VaultTreeIndex {
  static readonly createLinkKeyRules = createLinkKeyRules;
  readonly byPath: ReadonlyMap<string, FlatTreeNode>;
  private readonly nodeCache: Map<number, FlatTreeNode>;
  private flatNodes: FlatTreeNode[] | null = null;

  private constructor(
    readonly columns: VaultTreeColumns,
    readonly version: number,
    private readonly rulesProvider: LinkKeyRulesProvider,
    nodeCache?: Map<number, FlatTreeNode>,
  ) {
    this.nodeCache = nodeCache ?? new Map();
    this.byPath = new PathNodeMap(this);
  }

  static empty(
    version = 0,
    rules?: LinkKeyRulesSource,
  ): VaultTreeIndex {
    return new VaultTreeIndex(
      EMPTY_COLUMNS,
      version,
      linkKeyRulesProvider(rules),
    );
  }

  static from(
    nodes: readonly FlatTreeNode[],
    version = 0,
    rules?: LinkKeyRulesSource,
  ): VaultTreeIndex {
    return new VaultTreeIndex(
      columnsFromFlatNodes(nodes),
      version,
      linkKeyRulesProvider(rules),
    );
  }

  static fromColumns(
    columns: VaultTreeColumns,
    version = 0,
    rules?: LinkKeyRulesSource,
  ): VaultTreeIndex {
    return new VaultTreeIndex(
      columns,
      version,
      linkKeyRulesProvider(rules),
    );
  }

  /** Decode BTRE bytes into a fresh index; malformed payloads return the coded
   *  error and produce no partial snapshot. */
  static decode(
    data: unknown,
    version = 0,
    rules?: LinkKeyRulesSource,
  ): TreeIndexDecodeResult {
    const decoded = decodeTreeColumns(data);
    if (!decoded.ok) return { ok: false, error: decoded.error };
    return {
      ok: true,
      index: VaultTreeIndex.fromColumns(decoded.value, version, rules),
    };
  }

  get count(): number {
    return this.columns.count;
  }

  get treeVersion(): number {
    return this.version;
  }

  /** Legacy adapter shape; wrappers are cached per snapshot row. */
  get nodes(): readonly FlatTreeNode[] {
    return this.toFlatNodes();
  }

  nodeAt(row: number): FlatTreeNode {
    const cached = this.nodeCache.get(row);
    if (cached) return cached;
    const node = nodeFromColumns(this.columns, row);
    this.nodeCache.set(row, node);
    return node;
  }

  materializeRows(rows: Uint32Array | readonly number[]): FlatTreeNode[] {
    const nodes: FlatTreeNode[] = [];
    for (let index = 0; index < rows.length; index++) {
      nodes.push(this.nodeAt(rows[index]!));
    }
    return nodes;
  }

  getByPath(path: string): FlatTreeNode | undefined {
    const row = this.columns.byPath.get(path);
    return row === undefined ? undefined : this.nodeAt(row);
  }

  isKnownPath(path: string): boolean {
    return this.columns.byPath.has(path);
  }

  /** Compatibility adapter for consumers still passing FlatTreeNode[]. */
  toFlatNodes(): FlatTreeNode[] {
    if (this.flatNodes) return this.flatNodes;
    const nodes: FlatTreeNode[] = [];
    for (let row = 0; row < this.columns.count; row++) nodes.push(this.nodeAt(row));
    this.flatNodes = nodes;
    return nodes;
  }

  /**
   * Copy-on-write metadata patch: copies only the mtime column (and the
   * lazily materialized node wrappers for changed rows), shares all other
   * column arrays/maps, and publishes a bumped version. Returns `this` when
   * no patch changes a stored mtime.
   */
  patchMetadata(
    patches: ReadonlyMap<string, number>,
    version = this.version + 1,
  ): VaultTreeIndex {
    if (patches.size === 0) return this;
    const paths = this.columns.paths;
    let nextMtime: Uint32Array | null = null;
    let changedRows: number[] | null = null;
    for (let row = 0; row < paths.length; row++) {
      const requested = patches.get(paths[row]!);
      if (requested === undefined) continue;
      const nextValue =
        requested > 0 ? Math.min(Math.floor(requested), 0xffffffff) : 0;
      if (nextValue === this.columns.mtime[row]) continue;
      if (!nextMtime) nextMtime = this.columns.mtime.slice();
      nextMtime[row] = nextValue;
      (changedRows ??= []).push(row);
    }
    if (!nextMtime) return this;

    const nextColumns: VaultTreeColumns = {
      ...this.columns,
      mtime: nextMtime,
    };
    let nextCache: Map<number, FlatTreeNode> | undefined;
    if (this.nodeCache.size > 0) {
      nextCache = new Map(this.nodeCache);
      for (const row of changedRows!) nextCache.delete(row);
    }
    const nextVersion = version > this.version ? version : this.version + 1;
    return new VaultTreeIndex(
      nextColumns,
      nextVersion,
      this.rulesProvider,
      nextCache,
    );
  }

  /**
   * Resolve a wikilink or path reference.
   *
   * The Rust rules normalize the target (`|alias` and `#anchor` dropped,
   * escaped pipe and NBSP repaired, NFC, internal `\` as `/`, lowercased) and
   * scope it: an empty target names the source note, `./`/`../` resolve
   * against its folder, `/` is vault-root exact with no suffix fallback.
   * Multiple files answering one spelling are disambiguated by the canonical
   * Rust candidate order (directory proximity, then shortest path).
   */
  findLinkTarget(name: string, sourcePath?: string): LinkTarget | undefined {
    const activeRules = this.rulesProvider();
    const lookup = activeRules?.lookup(name, sourcePath);
    if (!lookup) return undefined;
    const columns = this.columns;
    if (lookup.scope === "source") {
      const row = sourcePath ? columns.byPath.get(sourcePath) : undefined;
      return row === undefined ? undefined : toLinkTarget(this.nodeAt(row));
    }
    const bucket = columns.linkLookupIndex.get(lookup.key);
    if (bucket === undefined) return undefined;
    const start = columns.linkLookupStarts[bucket]!;
    const end = columns.linkLookupStarts[bucket + 1]!;
    if (start === end) return undefined;

    const rows = columns.linkLookupRows;
    const ranks = columns.linkLookupRanks;
    const maxRank = lookup.scope === "exact" ? EXACT_PATH_MAX_RANK : 255;
    const rules = sourcePath ? activeRules : null;
    let bestRow = -1;
    let bestRank = 0;
    for (let index = start; index < end; index++) {
      const rank = ranks[index]!;
      if (rank > maxRank) break;
      const row = rows[index]!;
      if (bestRow === -1) {
        bestRow = row;
        bestRank = rank;
        continue;
      }
      if (
        rules &&
        rules.compare(
          sourcePath!,
          { path: columns.paths[row]!, rank },
          { path: columns.paths[bestRow]!, rank: bestRank },
        ) < 0
      ) {
        bestRow = row;
        bestRank = rank;
      }
    }
    return bestRow === -1 ? undefined : toLinkTarget(this.nodeAt(bestRow));
  }

  /** Resolve a creatable note path using this index's canonical link rules. */
  resolveCreationTarget(
    raw: string,
    sourcePath: string | undefined,
    sameFolder: boolean,
  ): { path: string; parent: string | null } | null {
    return resolveCreationTargetWithRules(
      this.rulesProvider(),
      raw,
      sourcePath,
      sameFolder,
    );
  }
}

function toLinkTarget(node: FlatTreeNode): LinkTarget {
  return {
    type: node.kind === "folder" ? "folder" : "note",
    path: node.path,
    name: node.name,
    ...(node.leafKind !== undefined ? { leafKind: node.leafKind } : {}),
  };
}

/**
 * Resolve a raw link query into the note path to create: canonical target
 * text, source-relative/root scoping, and the same-folder parent decision
 * (relative and root targets are already scoped, so they are not
 * re-parented). `null` when the query names nothing creatable. The caller owns
 * writing the final `.md` name.
 */
export function resolveCreationTarget(
  raw: string,
  sourcePath: string | undefined,
  sameFolder: boolean,
  rules: LinkKeyRules | null,
): { path: string; parent: string | null } | null {
  return resolveCreationTargetWithRules(rules, raw, sourcePath, sameFolder);
}

export function resolveCreationTargetWithRules(
  rules: LinkKeyRules | null,
  raw: string,
  sourcePath: string | undefined,
  sameFolder: boolean,
): { path: string; parent: string | null } | null {
  const lookup = rules?.lookup(raw, sourcePath);
  const path = lookup?.path.trim() ?? "";
  if (!lookup || !lookup.text || !path) return null;
  // `.`/`..`/`dir/` name a folder, not a note.
  if (
    lookup.text.endsWith("/") ||
    lookup.text === "." ||
    lookup.text === ".."
  ) {
    return null;
  }
  if (
    /[<>:"|?*]/.test(path) ||
    path.split("/").some((segment) => segment === ".." || segment === ".")
  ) {
    return null;
  }
  return {
    path,
    parent:
      lookup.scope !== "exact" && sameFolder && sourcePath
        ? dirname(sourcePath) || null
        : null,
  };
}
