import type { GraphData, GraphNodeMeta, GraphSnapshot } from "../types";

/** Decode a binary graph snapshot produced by Rust `encode_graph_snapshot_binary`. */
function decodeBinaryGraphSnapshotV1(buffer: ArrayBuffer): GraphSnapshot {
  const u32Header = new Uint32Array(buffer, 0, 6);
  const nodeCount = u32Header[2];
  const edgeCount = u32Header[3];
  const jsonMetaLen = u32Header[4];
  const padBytes = u32Header[5];

  const jsonBytes = new Uint8Array(buffer, 24, jsonMetaLen);
  const jsonStr = new TextDecoder().decode(jsonBytes);
  const nodes = JSON.parse(jsonStr) as GraphNodeMeta[];

  const edgesStart = 24 + jsonMetaLen + padBytes;
  const edges = new Uint32Array(buffer, edgesStart, edgeCount * 2);

  const weightsStart = edgesStart + edgeCount * 8;
  const edgeWeights = new Float32Array(buffer, weightsStart, edgeCount);

  return {
    node_count: nodeCount,
    nodes,
    edges,
    edge_weights: edgeWeights,
  };
}

function decodeBinaryGraphSnapshotV2(buffer: ArrayBuffer): GraphSnapshot {
  const u32Header = new Uint32Array(buffer, 0, 20);
  const nodeCount = u32Header[2];
  const edgeCount = u32Header[3];
  const uniqueTagCount = u32Header[4];
  const totalNodeTags = u32Header[5];

  const offsetFlags = u32Header[6];
  const offsetClusters = u32Header[7];
  const offsetScaleInputs = u32Header[8];
  const offsetEdges = u32Header[9];
  const offsetEdgeWeights = u32Header[10];
  const offsetAdj = u32Header[11];
  const offsetFwd = u32Header[12];
  const offsetBwd = u32Header[13];
  const offsetNodeTags = u32Header[14];
  const offsetTagDict = u32Header[15];
  const offsetPaths = u32Header[16];

  const flags = new Uint8Array(buffer, offsetFlags, nodeCount);
  const cluster = new Uint32Array(buffer, offsetClusters, nodeCount);
  const scaleInputs = new Float32Array(buffer, offsetScaleInputs, nodeCount);
  const edges = new Uint32Array(buffer, offsetEdges, edgeCount * 2);
  const edgeWeights = new Float32Array(buffer, offsetEdgeWeights, edgeCount);

  const adjOffsets = new Uint32Array(buffer, offsetAdj, nodeCount + 1);
  const adjTargets = new Uint32Array(buffer, offsetAdj + (nodeCount + 1) * 4, edgeCount * 2);

  const fwdOffsets = new Uint32Array(buffer, offsetFwd, nodeCount + 1);
  const fwdTargets = new Uint32Array(buffer, offsetFwd + (nodeCount + 1) * 4, edgeCount);

  const bwdOffsets = new Uint32Array(buffer, offsetBwd, nodeCount + 1);
  const bwdTargets = new Uint32Array(buffer, offsetBwd + (nodeCount + 1) * 4, edgeCount);

  const nodeTagOffsets = new Uint32Array(buffer, offsetNodeTags, nodeCount + 1);
  const nodeTagIds = new Uint32Array(buffer, offsetNodeTags + (nodeCount + 1) * 4, totalNodeTags);

  const tagOffsets = new Uint32Array(buffer, offsetTagDict, uniqueTagCount + 1);
  const tagPayloadLen = new Uint32Array(buffer, offsetTagDict + (uniqueTagCount + 1) * 4, 1)[0];
  const tagPayload = new Uint8Array(buffer, offsetTagDict + (uniqueTagCount + 2) * 4, tagPayloadLen);
  const utf8Decoder = new TextDecoder();
  const tagPayloadStr = utf8Decoder.decode(tagPayload);
  const uniqueTags = Array.from({ length: uniqueTagCount }, (_, t) =>
    tagPayloadStr.slice(tagOffsets[t], tagOffsets[t + 1]),
  );

  const pathOffsets = new Uint32Array(buffer, offsetPaths, nodeCount + 1);
  const pathPayloadLen = new Uint32Array(buffer, offsetPaths + (nodeCount + 1) * 4, 1)[0];
  const pathPayload = new Uint8Array(buffer, offsetPaths + (nodeCount + 2) * 4, pathPayloadLen);
  const pathPayloadStr = utf8Decoder.decode(pathPayload);
  const paths = Array.from({ length: nodeCount }, (_, i) =>
    pathPayloadStr.slice(pathOffsets[i], pathOffsets[i + 1]),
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
  };

  return {
    node_count: nodeCount,
    nodes,
    edges,
    edge_weights: edgeWeights,
    precomputedData,
  };
}

/** Decode a binary graph snapshot produced by Rust `encode_graph_snapshot_binary`. */
export function decodeBinaryGraphSnapshot(buffer: ArrayBuffer): GraphSnapshot {
  if (buffer.byteLength < 24) {
    throw new Error("Invalid graph snapshot binary format (buffer too small)");
  }
  const u8 = new Uint8Array(buffer, 0, 4);
  // Magic "BGRP"
  if (u8[0] !== 66 || u8[1] !== 71 || u8[2] !== 82 || u8[3] !== 80) {
    throw new Error("Invalid graph snapshot binary format (bad magic)");
  }

  const u32Header = new Uint32Array(buffer, 0, 2);
  const version = u32Header[1];
  if (version === 1) {
    return decodeBinaryGraphSnapshotV1(buffer);
  }
  if (version === 2) {
    return decodeBinaryGraphSnapshotV2(buffer);
  }
  throw new Error(`Unsupported graph snapshot binary version ${version}`);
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
  };
}
