// Binary wire decoder for native core-process graph session responses
// (`crates/basalt-napi/src/commands/graph_session/wire.rs`).
//
// Formats:
// - `BGS1` (36-byte header): `graph_session_open` response (full or unchanged).
// - `BGST` (16-byte header): `graph_session_step` response (positions frame).

export const OPEN_MAGIC = "BGS1";
export const OPEN_VERSION = 1;
export const OPEN_HEADER_BYTES = 36;

export const STEP_MAGIC = "BGST";
export const STEP_HEADER_BYTES = 16;

const NODE_FLAG_TAG = 1 << 0;
const NODE_FLAG_FOLDER = 1 << 1;
const NODE_FLAG_ATTACHMENT = 1 << 2;
const NODE_FLAG_UNRESOLVED = 1 << 3;

const EDGE_FLAG_FOLDER = 1 << 0;
const EDGE_FLAG_REVERSE_DUPLICATE = 1 << 1;

const LEAF_KINDS: readonly (string | null)[] = [
  null,
  "markdown",
  "canvas",
  "kanban",
  "drawing",
  "calendar",
];

const utf8Decoder = new TextDecoder("utf-8");

export interface DecodedGraphSessionUnchanged {
  unchanged: true;
  nodeCount: number;
  edgeCount: number;
  revisionHash: bigint;
  alpha: number;
  settled: boolean;
  localRootIdx: number;
  positions: Float32Array;
}

export interface DecodedGraphSessionFull {
  unchanged: false;
  nodeCount: number;
  edgeCount: number;
  revisionHash: bigint;
  alpha: number;
  settled: boolean;
  localRootIdx: number;
  positions: Float32Array;
  sizes: Float32Array;
  landmarkScores: Float32Array;
  revealTimes: Uint32Array;
  reveal: Float64Array;
  clusters: Uint32Array;
  edges: Uint32Array;
  colorGroupIndices: Uint8Array;
  nodeFlags: Uint8Array;
  edgeFlags: Uint8Array;
  edgeFolders: Float32Array;
  edgeDuplicates: Float32Array;
  isTag: boolean[];
  isFolder: boolean[];
  isAttachment: boolean[];
  isUnresolved: boolean[];
  leafKinds: (string | null)[];
  paths: string[];
  adj: number[][];
  edgeAdj: number[][];
  forwardAdj: number[][];
}

export type DecodedGraphSessionOpen =
  | DecodedGraphSessionUnchanged
  | DecodedGraphSessionFull;

export interface DecodedGraphSessionStep {
  nodeCount: number;
  alpha: number;
  settled: boolean;
  positions: Float32Array;
}

function readMagic(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

function assertRemaining(
  bytes: Uint8Array,
  offset: number,
  needed: number,
  label: string,
): void {
  if (offset + needed > bytes.byteLength) {
    throw new Error(
      `Truncated graph session wire buffer at ${label}: need ${needed} bytes at offset ${offset}, have ${bytes.byteLength}`,
    );
  }
}

function copyF32Array(
  view: DataView,
  bytes: Uint8Array,
  offset: number,
  count: number,
): [Float32Array, number] {
  const byteLen = count * 4;
  assertRemaining(bytes, offset, byteLen, "f32[]");
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = view.getFloat32(offset + i * 4, true);
  }
  return [out, offset + byteLen];
}

function copyU32Array(
  view: DataView,
  bytes: Uint8Array,
  offset: number,
  count: number,
): [Uint32Array, number] {
  const byteLen = count * 4;
  assertRemaining(bytes, offset, byteLen, "u32[]");
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = view.getUint32(offset + i * 4, true);
  }
  return [out, offset + byteLen];
}

function copyU8Array(
  bytes: Uint8Array,
  offset: number,
  count: number,
): [Uint8Array, number] {
  assertRemaining(bytes, offset, count, "u8[]");
  const out = new Uint8Array(count);
  out.set(bytes.subarray(offset, offset + count));
  return [out, offset + count];
}

/** Decode a `BGS1` `graph_session_open` binary payload into owned typed arrays. */
export function decodeGraphSessionOpen(
  buf: Uint8Array,
): DecodedGraphSessionOpen {
  assertRemaining(buf, 0, OPEN_HEADER_BYTES, "BGS1 header");
  const magic = readMagic(buf, 0);
  if (magic !== OPEN_MAGIC) {
    throw new Error(`Invalid graph session open magic: expected ${OPEN_MAGIC}, got ${magic}`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const version = view.getUint32(4, true);
  if (version !== OPEN_VERSION) {
    throw new Error(`Unsupported graph session wire version: ${version}`);
  }
  const nodeCount = view.getUint32(8, true);
  const edgeCount = view.getUint32(12, true);
  const revisionHash = view.getBigUint64(16, true);
  const alpha = view.getFloat32(24, true);
  const settled = buf[28] !== 0;
  const unchanged = buf[29] !== 0;
  const localRootIdx = view.getInt32(32, true);

  let offset = OPEN_HEADER_BYTES;
  let positions: Float32Array;
  [positions, offset] = copyF32Array(view, buf, offset, nodeCount * 2);

  if (unchanged) {
    return {
      unchanged: true,
      nodeCount,
      edgeCount,
      revisionHash,
      alpha,
      settled,
      localRootIdx,
      positions,
    };
  }

  let sizes: Float32Array;
  let landmarkScores: Float32Array;
  let revealTimes: Uint32Array;
  let clusters: Uint32Array;
  let edges: Uint32Array;
  let colorGroupIndices: Uint8Array;
  let nodeFlags: Uint8Array;
  let edgeFlags: Uint8Array;

  [sizes, offset] = copyF32Array(view, buf, offset, nodeCount);
  [landmarkScores, offset] = copyF32Array(view, buf, offset, nodeCount);
  [revealTimes, offset] = copyU32Array(view, buf, offset, nodeCount);
  [clusters, offset] = copyU32Array(view, buf, offset, nodeCount);
  [edges, offset] = copyU32Array(view, buf, offset, edgeCount * 2);
  [colorGroupIndices, offset] = copyU8Array(buf, offset, nodeCount);
  [nodeFlags, offset] = copyU8Array(buf, offset, nodeCount);
  [edgeFlags, offset] = copyU8Array(buf, offset, edgeCount);

  const paths: string[] = [];
  for (let i = 0; i < nodeCount; i++) {
    assertRemaining(buf, offset, 2, `path[${i}] len`);
    const len = view.getUint16(offset, true);
    offset += 2;
    assertRemaining(buf, offset, len, `path[${i}] bytes`);
    paths.push(utf8Decoder.decode(buf.subarray(offset, offset + len)));
    offset += len;
  }

  const isTag: boolean[] = Array.from({ length: nodeCount }, () => false);
  const isFolder: boolean[] = Array.from({ length: nodeCount }, () => false);
  const isAttachment: boolean[] = Array.from({ length: nodeCount }, () => false);
  const isUnresolved: boolean[] = Array.from({ length: nodeCount }, () => false);
  const leafKinds: (string | null)[] = Array.from({ length: nodeCount }, () => null);
  const reveal = new Float64Array(nodeCount);

  for (let i = 0; i < nodeCount; i++) {
    const f = nodeFlags[i];
    isTag[i] = (f & NODE_FLAG_TAG) !== 0;
    isFolder[i] = (f & NODE_FLAG_FOLDER) !== 0;
    isAttachment[i] = (f & NODE_FLAG_ATTACHMENT) !== 0;
    isUnresolved[i] = (f & NODE_FLAG_UNRESOLVED) !== 0;
    const kindBits = (f >> 4) & 0x0f;
    leafKinds[i] = LEAF_KINDS[kindBits] ?? null;
    const t = revealTimes[i];
    reveal[i] = t === 0 ? Infinity : t;
  }

  const edgeFolders = new Float32Array(edgeCount);
  const edgeDuplicates = new Float32Array(edgeCount);
  const adj: number[][] = Array.from({ length: nodeCount }, () => []);
  const edgeAdj: number[][] = Array.from({ length: nodeCount }, () => []);
  const forwardAdj: number[][] = Array.from({ length: nodeCount }, () => []);

  for (let e = 0; e < edgeCount; e++) {
    const ef = edgeFlags[e];
    edgeFolders[e] = (ef & EDGE_FLAG_FOLDER) !== 0 ? 1 : 0;
    edgeDuplicates[e] = (ef & EDGE_FLAG_REVERSE_DUPLICATE) !== 0 ? 1 : 0;
    const u = edges[e * 2];
    const v = edges[e * 2 + 1];
    if (u < nodeCount && v < nodeCount) {
      adj[u].push(v);
      adj[v].push(u);
      edgeAdj[u].push(e);
      edgeAdj[v].push(e);
      forwardAdj[u].push(v);
    }
  }

  return {
    unchanged: false,
    nodeCount,
    edgeCount,
    revisionHash,
    alpha,
    settled,
    localRootIdx,
    positions,
    sizes,
    landmarkScores,
    revealTimes,
    reveal,
    clusters,
    edges,
    colorGroupIndices,
    nodeFlags,
    edgeFlags,
    edgeFolders,
    edgeDuplicates,
    isTag,
    isFolder,
    isAttachment,
    isUnresolved,
    leafKinds,
    paths,
    adj,
    edgeAdj,
    forwardAdj,
  };
}

/** Decode a `BGST` `graph_session_step` binary payload into owned positions. */
export function decodeGraphSessionStep(
  buf: Uint8Array,
): DecodedGraphSessionStep {
  assertRemaining(buf, 0, STEP_HEADER_BYTES, "BGST header");
  const magic = readMagic(buf, 0);
  if (magic !== STEP_MAGIC) {
    throw new Error(`Invalid graph session step magic: expected ${STEP_MAGIC}, got ${magic}`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const nodeCount = view.getUint32(4, true);
  const alpha = view.getFloat32(8, true);
  const settled = buf[12] !== 0;
  const [positions] = copyF32Array(view, buf, STEP_HEADER_BYTES, nodeCount * 2);
  return { nodeCount, alpha, settled, positions };
}
