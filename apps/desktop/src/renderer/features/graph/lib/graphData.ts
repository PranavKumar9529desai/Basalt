import type { GraphData, GraphNodeMeta, GraphSnapshot } from "../types";

/** Decode a binary graph snapshot produced by Rust `encode_graph_snapshot_binary`. */
function decodeBinaryGraphSnapshotV3(buffer: ArrayBufferLike, baseOffset = 0): GraphSnapshot {
  const u32Header = new Uint32Array(buffer, baseOffset, 20);
  const nodeCount = u32Header[2];
  const edgeCount = u32Header[3];
  const uniqueTagCount = u32Header[4];

  const offsetFlags = baseOffset + u32Header[6];
  const offsetClusters = baseOffset + u32Header[7];
  const offsetScaleInputs = baseOffset + u32Header[8];
  const offsetEdges = baseOffset + u32Header[9];
  const offsetEdgeWeights = baseOffset + u32Header[10];
  const offsetAdj = baseOffset + u32Header[11];
  const offsetFwd = baseOffset + u32Header[12];
  const offsetBwd = baseOffset + u32Header[13];
  const offsetNodeTags = baseOffset + u32Header[14];
  const offsetTagDict = baseOffset + u32Header[15];
  const offsetPaths = baseOffset + u32Header[16];
  const offsetTimes = baseOffset + u32Header[17];
  const times = new Uint32Array(buffer, offsetTimes, nodeCount);
  const flags = new Uint8Array(buffer, offsetFlags, nodeCount);
  const cluster = new Uint32Array(buffer, offsetClusters, nodeCount);
  const scaleInputs = new Float32Array(buffer, offsetScaleInputs, nodeCount);
  const edges = new Uint32Array(buffer, offsetEdges, edgeCount * 2);
  const edgeWeights = new Float32Array(buffer, offsetEdgeWeights, edgeCount);

  const adjOffsets = new Uint32Array(buffer, offsetAdj, nodeCount + 1);
  const adjTargetCount = adjOffsets[nodeCount] ?? 0;
  const adjTargets = new Uint32Array(buffer, offsetAdj + (nodeCount + 1) * 4, adjTargetCount);

  const fwdOffsets = new Uint32Array(buffer, offsetFwd, nodeCount + 1);
  const fwdTargetCount = fwdOffsets[nodeCount] ?? 0;
  const fwdTargets = new Uint32Array(buffer, offsetFwd + (nodeCount + 1) * 4, fwdTargetCount);

  const bwdOffsets = new Uint32Array(buffer, offsetBwd, nodeCount + 1);
  const bwdTargetCount = bwdOffsets[nodeCount] ?? 0;
  const bwdTargets = new Uint32Array(buffer, offsetBwd + (nodeCount + 1) * 4, bwdTargetCount);

  const nodeTagOffsets = new Uint32Array(buffer, offsetNodeTags, nodeCount + 1);
  const actualNodeTags = nodeTagOffsets[nodeCount] ?? 0;
  const nodeTagIds = new Uint32Array(buffer, offsetNodeTags + (nodeCount + 1) * 4, actualNodeTags);
  const tagOffsets = new Uint32Array(buffer, offsetTagDict, uniqueTagCount + 1);
  const tagPayloadLen = new Uint32Array(buffer, offsetTagDict + (uniqueTagCount + 1) * 4, 1)[0];
  const tagPayload = new Uint8Array(buffer, offsetTagDict + (uniqueTagCount + 2) * 4, tagPayloadLen);
  const utf8Decoder = new TextDecoder();
  const uniqueTags = Array.from({ length: uniqueTagCount }, (_, t) =>
    utf8Decoder.decode(tagPayload.subarray(tagOffsets[t], tagOffsets[t + 1])),
  );
  const pathOffsets = new Uint32Array(buffer, offsetPaths, nodeCount + 1);
  const pathPayloadLen = new Uint32Array(buffer, offsetPaths + (nodeCount + 1) * 4, 1)[0];
  const pathPayload = new Uint8Array(buffer, offsetPaths + (nodeCount + 2) * 4, pathPayloadLen);
  const paths = Array.from({ length: nodeCount }, (_, i) =>
    utf8Decoder.decode(pathPayload.subarray(pathOffsets[i], pathOffsets[i + 1])),
  );

  const tags: string[][] = [];
  for (let i = 0; i < nodeCount; i++) {
    const start = nodeTagOffsets[i];
    const end = nodeTagOffsets[i + 1];
    const nodeTags: string[] = [];
    for (let k = start; k < end; k++) {
      nodeTags.push(uniqueTags[nodeTagIds[k]] ?? "");
    }
    tags.push(nodeTags);
  }

  const LEAF_KIND_MAP: (string | null)[] = [null, "markdown", "drawing", "canvas", "kanban", "calendar"];
  const isTag: boolean[] = [];
  const isFolder: boolean[] = [];
  const attach: boolean[] = [];
  const isUnresolved: boolean[] = [];
  const leafKinds: (string | null)[] = [];
  const nodes: GraphNodeMeta[] = [];

  for (let i = 0; i < nodeCount; i++) {
    const f = flags[i];
    const tag = (f & 1) !== 0;
    const folder = (f & 2) !== 0;
    const att = (f & 4) !== 0;
    const unres = (f & 8) !== 0;
    const lk = LEAF_KIND_MAP[f >> 4] ?? null;

    isTag.push(tag);
    isFolder.push(folder);
    attach.push(att);
    isUnresolved.push(unres);
    leafKinds.push(lk);

    nodes.push({
      path: paths[i] ?? "",
      tags: tags[i] ?? [],
      is_attachment: att,
      is_tag: tag,
      is_folder: folder,
      is_unresolved: unres,
      cluster: cluster[i] ?? 0,
      leaf_kind: lk,
    });
  }

  const adj: number[][] = [];
  const forwardAdj: number[][] = [];
  const backwardAdj: number[][] = [];

  for (let i = 0; i < nodeCount; i++) {
    adj.push(Array.from(adjTargets.subarray(adjOffsets[i], adjOffsets[i + 1])));
    forwardAdj.push(Array.from(fwdTargets.subarray(fwdOffsets[i], fwdOffsets[i + 1])));
    backwardAdj.push(Array.from(bwdTargets.subarray(bwdOffsets[i], bwdOffsets[i + 1])));
  }

  const clusterCount = new Set(cluster).size;

  const precomputedData: GraphData = {
    paths,
    tags,
    attach,
    isTag,
    isFolder,
    isUnresolved,
    leafKinds,
    edges,
    edgeWeights,
    cluster,
    clusterCount,
    adj,
    forwardAdj,
    backwardAdj,
    scaleInputs,
    reveal: deriveReveal(
      nodeCount,
      times,
      isTag,
      isUnresolved,
      isFolder,
      attach,
      adj,
    ),
  };

  return {
    node_count: nodeCount,
    nodes,
    times,
    edges,
    edge_weights: edgeWeights,
    precomputedData,
  };
}

/**
 * Reveal time for the timelapse. File nodes use their own `min(ctime, mtime)`;
 * synthesized tag/folder/unresolved nodes reveal with their first source note,
 * and an attachment with no stat falls back to its source note.
 */
function deriveReveal(
  nodeCount: number,
  times: ArrayLike<number>,
  isTag: boolean[],
  isUnresolved: boolean[],
  isFolder: boolean[],
  attach: boolean[],
  adj: number[][],
): Float64Array {
  const noteTime = (i: number): number => {
    const t = times[i] ?? 0;
    return t > 0 ? t : Number.POSITIVE_INFINITY;
  };
  const reveal = new Float64Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    if (!isTag[i] && !isUnresolved[i] && !isFolder[i] && !attach[i]) {
      reveal[i] = noteTime(i);
      continue;
    }
    let min = Number.POSITIVE_INFINITY;
    for (const j of adj[i]) {
      if (!isTag[j] && !isUnresolved[j] && !isFolder[j] && !attach[j]) {
        min = Math.min(min, noteTime(j));
      }
    }
    reveal[i] =
      attach[i] && noteTime(i) !== Number.POSITIVE_INFINITY ? noteTime(i) : min;
  }
  return reveal;
}

/** Decode a binary graph snapshot produced by Rust `encode_graph_snapshot_binary`. */
export function decodeBinaryGraphSnapshot(input: ArrayBufferLike | ArrayBufferView): GraphSnapshot {
  let buffer: ArrayBufferLike;
  let baseOffset = 0;
  let byteLength = 0;

  if (input instanceof ArrayBuffer) {
    buffer = input;
    baseOffset = 0;
    byteLength = input.byteLength;
  } else if (ArrayBuffer.isView(input)) {
    buffer = input.buffer;
    baseOffset = input.byteOffset;
    byteLength = input.byteLength;
  } else {
    throw new Error("Invalid graph snapshot binary format (expected ArrayBuffer)");
  }

  if (byteLength < 64) {
    throw new Error("Invalid graph snapshot binary format (buffer too small)");
  }
  const u8 = new Uint8Array(buffer, baseOffset, 4);
  // Magic "BGRP"
  if (u8[0] !== 66 || u8[1] !== 71 || u8[2] !== 82 || u8[3] !== 80) {
    throw new Error("Invalid graph snapshot binary format (bad magic)");
  }

  const u32Header = new Uint32Array(buffer, baseOffset, 2);
  const version = u32Header[1];
  if (version !== 3) {
    throw new Error(`Unsupported graph snapshot binary version ${version}`);
  }
  return decodeBinaryGraphSnapshotV3(buffer, baseOffset);
}

/** Shape the `get_graph` snapshot into the engine's full-graph arrays. */
export function snapshotToGraphData(g: GraphSnapshot): GraphData {
  if (g.precomputedData) {
    return g.precomputedData;
  }
  const paths = g.nodes.map((n) => n.path);
  const tags = g.nodes.map((n) => n.tags);
  const attach = g.nodes.map((n) => n.is_attachment);
  const isTag = g.nodes.map((n) => n.is_tag);
  const isFolder = g.nodes.map((n) => n.is_folder);
  const isUnresolved = g.nodes.map((n) => !!n.is_unresolved);
  const leafKinds = g.nodes.map((n) => n.leaf_kind ?? null);
  const edges =
    g.edges instanceof Uint32Array ? g.edges : Uint32Array.from(g.edges);
  const edgeWeights =
    g.edge_weights instanceof Float32Array
      ? g.edge_weights
      : Float32Array.from(g.edge_weights ?? []);
  const cluster = Uint32Array.from(g.nodes.map((n) => n.cluster));
  const clusterCount = new Set(cluster).size;
  const adj: number[][] = Array.from({ length: g.nodes.length }, () => []);
  const forwardAdj: number[][] = Array.from({ length: g.nodes.length }, () => []);
  const backwardAdj: number[][] = Array.from({ length: g.nodes.length }, () => []);
  for (let e = 0; e < edges.length; e += 2) {
    const u = edges[e];
    const v = edges[e + 1];
    adj[u].push(v);
    adj[v].push(u);
    forwardAdj[u].push(v);
    backwardAdj[v].push(u);
  }
  // Sizing importance = number of *note* neighbors. Notes size by link
  // degree; the Rust-emitted tag nodes size by their note count. Tag→tag
  // (parent/child) edges don't inflate either.
  const scaleInputs = new Float32Array(g.nodes.length);
  for (let i = 0; i < g.nodes.length; i++) {
    if (isUnresolved[i]) {
      scaleInputs[i] = 1;
      continue;
    }
    let d = 0;
    for (const j of adj[i]) if (!isTag[j]) d++;
    scaleInputs[i] = d;
  }
  const reveal = deriveReveal(
    g.nodes.length,
    g.times ?? [],
    isTag,
    isUnresolved,
    isFolder,
    attach,
    adj,
  );
  return {
    paths,
    tags,
    attach,
    isTag,
    isFolder,
    isUnresolved,
    leafKinds,
    edges,
    edgeWeights,
    cluster,
    clusterCount,
    adj,
    forwardAdj,
    backwardAdj,
    scaleInputs,
    reveal,
  };
}
