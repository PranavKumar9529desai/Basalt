import { basename } from "@workspace/ui";
import type { DocumentKind } from "@workspace/app-api";
import type {
  FlatTreeNode,
  TreeDecodeErrorCode,
  TreeDecodeResult,
  VaultTreeColumns,
  VaultTreeLinkLookup,
} from "../types";

const EMPTY_U32 = new Uint32Array(0);
const EMPTY_U8 = new Uint8Array(0);
const EMPTY_STRINGS: readonly string[] = Object.freeze([]);

const LEAF_KIND_BY_TAG: Record<number, DocumentKind | undefined> = Object.freeze({
  1: "markdown",
  2: "drawing",
  3: "canvas",
  4: "kanban",
  5: "calendar",
});

const LEAF_TAG_BY_KIND: Record<DocumentKind, number> = Object.freeze({
  markdown: 1,
  drawing: 2,
  canvas: 3,
  kanban: 4,
  calendar: 5,
});

/** One shared UTF-8 decoder; invalid bytes reject the whole payload. */
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function failure(code: TreeDecodeErrorCode, message: string): TreeDecodeResult {
  return { ok: false, error: { code, message } };
}

function asBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

function decodeUtf8(bytes: Uint8Array, start: number, length: number): string | null {
  try {
    return UTF8_DECODER.decode(bytes.subarray(start, start + length));
  } catch {
    return null;
  }
}

/**
 * Read-only map view over the flat link index. Lookup ranges materialize
 * small subarray views on demand instead of one object per key at decode.
 */
class TreeLinkLookupMap
  implements ReadonlyMap<string, VaultTreeLinkLookup>
{
  constructor(
    private readonly index: ReadonlyMap<string, number>,
    private readonly starts: Uint32Array,
    private readonly rows: Uint32Array,
    private readonly ranks: Uint8Array,
  ) {}

  get size(): number {
    return this.index.size;
  }

  get(key: string): VaultTreeLinkLookup | undefined {
    const bucket = this.index.get(key);
    if (bucket === undefined) return undefined;
    const start = this.starts[bucket]!;
    const end = this.starts[bucket + 1]!;
    return {
      rows: this.rows.subarray(start, end),
      ranks: this.ranks.subarray(start, end),
    };
  }

  has(key: string): boolean { return this.index.has(key); }

  *entries(): MapIterator<[string, VaultTreeLinkLookup]> {
    for (const key of this.index.keys()) yield [key, this.get(key)!];
  }

  keys(): MapIterator<string> { return this.index.keys(); }

  *values(): MapIterator<VaultTreeLinkLookup> {
    for (const key of this.index.keys()) yield this.get(key)!;
  }

  forEach(
    callbackfn: (
      value: VaultTreeLinkLookup,
      key: string,
      map: ReadonlyMap<string, VaultTreeLinkLookup>,
    ) => void,
    thisArg?: unknown,
  ): void {
    for (const key of this.index.keys()) callbackfn.call(thisArg, this.get(key)!, key, this);
  }

  [Symbol.iterator](): MapIterator<[string, VaultTreeLinkLookup]> { return this.entries(); }
}

interface BuiltLinkIndex {
  readonly byKey: Map<string, number>;
  readonly starts: Uint32Array;
  readonly rows: Uint32Array;
  readonly ranks: Uint8Array;
}

/**
 * Group link entries by key in one pass, then order each key's rows by rank,
 * depth and path (the deterministic fallback before Rust proximity rules).
 * Rows and ranks live in separate flat arrays; only duplicate keys allocate a
 * temporary sort order.
 */
function buildLinkIndex(
  linkOffsets: Uint32Array,
  linkKeyStrings: readonly string[],
  linkRanks: Uint8Array,
  depth: Uint16Array,
  paths: readonly string[],
): BuiltLinkIndex {
  const byKey = new Map<string, number>();
  const counts: number[] = [];

  for (let row = 0; row < linkOffsets.length - 1; row++) {
    const start = linkOffsets[row]!;
    const end = linkOffsets[row + 1]!;
    for (let entry = start; entry < end; entry++) {
      const key = linkKeyStrings[entry]!;
      const bucket = byKey.get(key);
      if (bucket === undefined) {
        byKey.set(key, counts.length);
        counts.push(1);
      } else {
        counts[bucket]!++;
      }
    }
  }

  const starts = new Uint32Array(counts.length + 1);
  for (let bucket = 0; bucket < counts.length; bucket++) {
    starts[bucket + 1] = starts[bucket]! + counts[bucket]!;
  }
  const total = starts[counts.length]!;
  const rows = new Uint32Array(total);
  const ranks = new Uint8Array(total);
  const cursor = starts.slice(0, starts.length);

  for (let row = 0; row < linkOffsets.length - 1; row++) {
    const start = linkOffsets[row]!;
    const end = linkOffsets[row + 1]!;
    for (let entry = start; entry < end; entry++) {
      const bucket = byKey.get(linkKeyStrings[entry]!)!;
      const at = cursor[bucket]!;
      rows[at] = row;
      ranks[at] = linkRanks[entry]!;
      cursor[bucket] = at + 1;
    }
  }

  for (let bucket = 0; bucket < counts.length; bucket++) {
    const start = starts[bucket]!;
    const end = starts[bucket + 1]!;
    if (end - start <= 1) continue;

    const segmentRows = Array.from(rows.subarray(start, end));
    const segmentRanks = Array.from(ranks.subarray(start, end));
    const order = segmentRows.map((_, index) => index);
    order.sort((left, right) => {
      const rankDiff = segmentRanks[left]! - segmentRanks[right]!;
      if (rankDiff !== 0) return rankDiff;
      const leftRow = segmentRows[left]!;
      const rightRow = segmentRows[right]!;
      const depthDiff = depth[leftRow]! - depth[rightRow]!;
      if (depthDiff !== 0) return depthDiff;
      const leftPath = paths[leftRow]!;
      const rightPath = paths[rightRow]!;
      return leftPath < rightPath ? -1 : leftPath > rightPath ? 1 : 0;
    });
    for (let index = 0; index < order.length; index++) {
      const source = order[index]!;
      rows[start + index] = segmentRows[source]!;
      ranks[start + index] = segmentRanks[source]!;
    }
  }

  return { byKey, starts, rows, ranks };
}

function buildPathMap(paths: readonly string[]): Map<string, number> {
  const byPath = new Map<string, number>();
  for (let row = 0; row < paths.length; row++) byPath.set(paths[row]!, row);
  return byPath;
}

function assembleColumns(input: {
  formatVersion: number;
  flags: Uint8Array;
  depth: Uint16Array;
  childCount: Uint32Array;
  mtime: Uint32Array;
  ctime: Uint32Array;
  paths: string[];
  names: string[];
  linkOffsets: Uint32Array;
  linkKeyStrings: string[];
  linkRanks: Uint8Array;
}): VaultTreeColumns {
  const byPath = buildPathMap(input.paths);
  const link = buildLinkIndex(
    input.linkOffsets,
    input.linkKeyStrings,
    input.linkRanks,
    input.depth,
    input.paths,
  );
  return {
    formatVersion: input.formatVersion,
    flags: input.flags,
    depth: input.depth,
    childCount: input.childCount,
    mtime: input.mtime,
    ctime: input.ctime,
    paths: input.paths,
    names: input.names,
    count: input.paths.length,
    byPath,
    // Drop the decoded raw per-row link columns immediately after building
    // the grouped CSR lookup; only shared empty sentinels stay attached so
    // the read-only `VaultTreeColumns` contract remains satisfied.
    linkOffsets: EMPTY_U32,
    linkKeyStrings: EMPTY_STRINGS,
    linkRanks: EMPTY_U8,
    linkLookups: new TreeLinkLookupMap(link.byKey, link.starts, link.rows, link.ranks),
    linkLookupIndex: link.byKey,
    linkLookupStarts: link.starts,
    linkLookupRows: link.rows,
    linkLookupRanks: link.ranks,
  };
}

/**
 * Decode BTRE v1–v4 bytes directly into typed columns, a path→row map and
 * separate row/rank link lookups. No FlatTreeNode wrappers are allocated.
 * Malformed/truncated buffers fail closed with a coded error.
 */
export function decodeTreeColumns(data: unknown): TreeDecodeResult {
  const bytes = asBytes(data);
  if (!bytes) return failure("tree_invalid_input", "tree payload is not bytes");
  const length = bytes.byteLength;
  if (length < 4) {
    return failure("tree_truncated", "tree header is shorter than the magic");
  }
  if (
    bytes[0] !== 0x42 ||
    bytes[1] !== 0x54 ||
    bytes[2] !== 0x52 ||
    bytes[3] !== 0x45
  ) {
    return failure("tree_invalid_magic", "tree payload magic is not BTRE");
  }
  if (length < 12) {
    return failure("tree_truncated", "tree header is shorter than 12 bytes");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, length);
  const version = view.getUint32(4, true);
  if (version < 1 || version > 4) {
    return failure("tree_unsupported_version", `unsupported BTRE version ${version}`);
  }
  const count = view.getUint32(8, true);
  let offset = 12;

  if (version === 1 || version === 2) {
    if (offset + 2 > length) {
      return failure("tree_truncated", "vault path length is truncated");
    }
    const vaultLength = view.getUint16(offset, true);
    offset += 2;
    if (offset + vaultLength > length) {
      return failure("tree_truncated", "vault path is truncated");
    }
    if (decodeUtf8(bytes, offset, vaultLength) === null) {
      return failure("tree_invalid_utf8", "vault path is not valid UTF-8");
    }
    offset += vaultLength;
  }

  const minNodeSize = version >= 4 ? 18 : version >= 2 ? 17 : 9;
  if (count > Math.floor((length - offset) / minNodeSize)) {
    return failure("tree_count_mismatch", `declared ${count} nodes exceed the payload length`);
  }

  const flags = new Uint8Array(count);
  const depth = new Uint16Array(count);
  const childCount = new Uint32Array(count);
  const mtime = new Uint32Array(count);
  const ctime = new Uint32Array(count);
  const paths: string[] = [];
  const names: string[] = [];
  const linkOffsets = new Uint32Array(count + 1);
  const linkKeyStrings: string[] = [];
  const linkRanks: number[] = [];

  for (let row = 0; row < count; row++) {
    if (offset + 7 > length) {
      return failure("tree_truncated", `node ${row} header is truncated`);
    }
    flags[row] = bytes[offset++]!;
    depth[row] = view.getUint16(offset, true);
    offset += 2;
    childCount[row] = view.getUint32(offset, true);
    offset += 4;

    if (version >= 2) {
      if (offset + 8 > length) {
        return failure("tree_truncated", `node ${row} timestamps are truncated`);
      }
      mtime[row] = view.getUint32(offset, true);
      offset += 4;
      ctime[row] = view.getUint32(offset, true);
      offset += 4;
    }

    if (offset + 2 > length) return failure("tree_truncated", `node ${row} path length is truncated`);
    const pathLength = view.getUint16(offset, true);
    offset += 2;
    if (offset + pathLength > length) return failure("tree_truncated", `node ${row} path is truncated`);
    const path = decodeUtf8(bytes, offset, pathLength);
    if (path === null) {
      return failure("tree_invalid_utf8", `node ${row} path is not valid UTF-8`);
    }
    offset += pathLength;
    paths[row] = path;
    names[row] = basename(path);

    if (version >= 4) {
      if (offset + 1 > length) return failure("tree_truncated", `node ${row} key count is truncated`);
      const keyCount = bytes[offset++]!;
      for (let key = 0; key < keyCount; key++) {
        if (offset + 3 > length) {
          return failure("tree_truncated", `node ${row} link key is truncated`);
        }
        const rank = bytes[offset++]!;
        if (rank > 7) {
          return failure(
            "tree_invalid_link_rank",
            `node ${row} carries unknown link rank ${rank}`,
          );
        }
        const keyLength = view.getUint16(offset, true);
        offset += 2;
        if (offset + keyLength > length) {
          return failure("tree_truncated", `node ${row} link key is truncated`);
        }
        const key = decodeUtf8(bytes, offset, keyLength);
        if (key === null) {
          return failure(
            "tree_invalid_utf8",
            `node ${row} link key is not valid UTF-8`,
          );
        }
        offset += keyLength;
        linkKeyStrings.push(key);
        linkRanks.push(rank);
      }
    }
    linkOffsets[row + 1] = linkKeyStrings.length;
  }

  if (offset !== length) {
    return failure("tree_count_mismatch", `tree payload has ${length - offset} trailing bytes after ${count} nodes`);
  }

  return {
    ok: true,
    value: assembleColumns({
      formatVersion: version,
      flags,
      depth,
      childCount,
      mtime,
      ctime,
      paths,
      names,
      linkOffsets,
      linkKeyStrings,
      linkRanks: Uint8Array.from(linkRanks),
    }),
  };
}

/** Alias naming the direct decoder's output shape. */
export const decodeTreeBytes = decodeTreeColumns;

/** Build columnar storage from an already-materialized FlatTreeNode[] payload
 *  (legacy JSON callers and tests). The input nodes are copied, not held. */
export function columnsFromFlatNodes(nodes: readonly FlatTreeNode[]): VaultTreeColumns {
  const count = nodes.length;
  const flags = new Uint8Array(count);
  const depth = new Uint16Array(count);
  const childCount = new Uint32Array(count);
  const mtime = new Uint32Array(count);
  const ctime = new Uint32Array(count);
  const paths: string[] = [];
  const names: string[] = [];
  const linkOffsets = new Uint32Array(count + 1);
  const linkKeyStrings: string[] = [];
  const linkRanks: number[] = [];

  for (let row = 0; row < count; row++) {
    const node = nodes[row]!;
    const leafTag = node.leafKind ? LEAF_TAG_BY_KIND[node.leafKind] : 0;
    flags[row] = (node.kind === "folder" ? 1 : 0) | (leafTag << 1);
    depth[row] = node.depth < 0 ? 0 : Math.min(node.depth, 0xffff);
    childCount[row] = node.childCount < 0 ? 0 : Math.min(node.childCount, 0xffffffff);
    if (node.mtime !== undefined && node.mtime > 0) {
      mtime[row] = Math.min(Math.floor(node.mtime), 0xffffffff);
    }
    if (node.ctime !== undefined && node.ctime > 0) {
      ctime[row] = Math.min(Math.floor(node.ctime), 0xffffffff);
    }
    paths[row] = node.path;
    names[row] = node.name;
    const keys = node.linkKeys;
    if (keys) {
      for (const entry of keys) {
        linkKeyStrings.push(entry.key);
        linkRanks.push(entry.rank & 0xff);
      }
    }
    linkOffsets[row + 1] = linkKeyStrings.length;
  }

  return assembleColumns({
    formatVersion: 0,
    flags,
    depth,
    childCount,
    mtime,
    ctime,
    paths,
    names,
    linkOffsets,
    linkKeyStrings,
    linkRanks: Uint8Array.from(linkRanks),
  });
}

/** Materialize one row as the legacy FlatTreeNode shape. */
export function nodeFromColumns(columns: VaultTreeColumns, row: number): FlatTreeNode {
  const flags = columns.flags[row]!;
  const node: FlatTreeNode = {
    name: columns.names[row]!,
    path: columns.paths[row]!,
    kind: (flags & 1) !== 0 ? "folder" : "file",
    depth: columns.depth[row]!,
    childCount: columns.childCount[row]!,
  };
  const leafKind = LEAF_KIND_BY_TAG[flags >> 1];
  if (leafKind !== undefined) node.leafKind = leafKind;
  const mtime = columns.mtime[row]!;
  if (mtime > 0) node.mtime = mtime;
  const ctime = columns.ctime[row]!;
  if (ctime > 0) node.ctime = ctime;
  return node;
}

/** Materialize every row into the legacy FlatTreeNode[] adapter shape. */
export function columnsToFlatNodes(columns: VaultTreeColumns): FlatTreeNode[] {
  const nodes: FlatTreeNode[] = [];
  for (let row = 0; row < columns.count; row++) {
    nodes.push(nodeFromColumns(columns, row));
  }
  return nodes;
}

/**
 * Legacy compatibility decoder returning FlatTreeNode[]. New code decodes
 * through `decodeTreeColumns` and retains the previous index on failure; this
 * adapter keeps existing array/JSON callers unchanged.
 */
export function decodeBinaryTree(data: unknown): FlatTreeNode[] {
  if (Array.isArray(data)) {
    return data as FlatTreeNode[];
  }
  const result = decodeTreeColumns(data);
  if (!result.ok) return [];
  return columnsToFlatNodes(result.value);
}
