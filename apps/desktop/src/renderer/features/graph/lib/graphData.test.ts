import { describe, it, expect } from "vitest";
import { decodeBinaryGraphSnapshot, snapshotToGraphData } from "./graphData";
import type { GraphNodeMeta } from "../types";
import { buildColorArray, FALLBACK_COLORS } from "./themeColors";

describe("decodeBinaryGraphSnapshot", () => {
  function createTestBinarySnapshot(
    nodes: GraphNodeMeta[],
    edges: number[],
    edgeWeights: number[],
    times: number[] = nodes.map(() => 0),
  ): ArrayBuffer {
    const nodeCount = nodes.length;
    const edgeCount = Math.floor(edges.length / 2);

    const uniqueTags: string[] = [];
    const tagMap = new Map<string, number>();
    const nodeTagOffsets = new Uint32Array(nodeCount + 1);
    const nodeTagIdsList: number[] = [];

    nodeTagOffsets[0] = 0;
    for (let i = 0; i < nodeCount; i++) {
      for (const t of nodes[i].tags) {
        let tid = tagMap.get(t);
        if (tid === undefined) {
          tid = uniqueTags.length;
          uniqueTags.push(t);
          tagMap.set(t, tid);
        }
        nodeTagIdsList.push(tid);
      }
      nodeTagOffsets[i + 1] = nodeTagIdsList.length;
    }
    const nodeTagIds = new Uint32Array(nodeTagIdsList);

    const tagOffsets = new Uint32Array(uniqueTags.length + 1);
    const tagBytesList: number[] = [];
    tagOffsets[0] = 0;
    const encoder = new TextEncoder();
    for (let t = 0; t < uniqueTags.length; t++) {
      const b = encoder.encode(uniqueTags[t]);
      for (let j = 0; j < b.length; j++) tagBytesList.push(b[j]);
      tagOffsets[t + 1] = tagBytesList.length;
    }
    const tagPayload = new Uint8Array(tagBytesList);

    const pathOffsets = new Uint32Array(nodeCount + 1);
    const pathBytesList: number[] = [];
    pathOffsets[0] = 0;
    for (let i = 0; i < nodeCount; i++) {
      const b = encoder.encode(nodes[i].path);
      for (let j = 0; j < b.length; j++) pathBytesList.push(b[j]);
      pathOffsets[i + 1] = pathBytesList.length;
    }
    const pathPayload = new Uint8Array(pathBytesList);

    const adjOffsets = new Uint32Array(nodeCount + 1);
    const fwdOffsets = new Uint32Array(nodeCount + 1);
    const bwdOffsets = new Uint32Array(nodeCount + 1);

    for (let e = 0; e < edges.length; e += 2) {
      const u = edges[e];
      const v = edges[e + 1];
      if (u < nodeCount) { adjOffsets[u + 1]++; fwdOffsets[u + 1]++; }
      if (v < nodeCount) { adjOffsets[v + 1]++; bwdOffsets[v + 1]++; }
    }
    for (let i = 0; i < nodeCount; i++) {
      adjOffsets[i + 1] += adjOffsets[i];
      fwdOffsets[i + 1] += fwdOffsets[i];
      bwdOffsets[i + 1] += bwdOffsets[i];
    }
    const adjTargets = new Uint32Array(adjOffsets[nodeCount]);
    const fwdTargets = new Uint32Array(fwdOffsets[nodeCount]);
    const bwdTargets = new Uint32Array(bwdOffsets[nodeCount]);
    const curAdj = new Uint32Array(adjOffsets);
    const curFwd = new Uint32Array(fwdOffsets);
    const curBwd = new Uint32Array(bwdOffsets);

    for (let e = 0; e < edges.length; e += 2) {
      const u = edges[e];
      const v = edges[e + 1];
      if (u < nodeCount) {
        adjTargets[curAdj[u]++] = v;
        fwdTargets[curFwd[u]++] = v;
      }
      if (v < nodeCount) {
        adjTargets[curAdj[v]++] = u;
        bwdTargets[curBwd[v]++] = u;
      }
    }

    const scaleInputs = new Float32Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) {
      if (nodes[i].is_unresolved) {
        scaleInputs[i] = 1;
        continue;
      }
      let d = 0;
      for (let k = adjOffsets[i]; k < adjOffsets[i + 1]; k++) {
        const neighbor = adjTargets[k];
        if (neighbor < nodeCount && !nodes[neighbor].is_tag) d++;
      }
      scaleInputs[i] = d;
    }

    const flags = new Uint8Array(nodeCount);
    const clusters = new Uint32Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) {
      let f = 0;
      if (nodes[i].is_tag) f |= 1;
      if (nodes[i].is_folder) f |= 2;
      if (nodes[i].is_attachment) f |= 4;
      if (nodes[i].is_unresolved) f |= 8;
      flags[i] = f;
      clusters[i] = nodes[i].cluster;
    }

    const buf: number[] = [];
    const pad8 = () => { while (buf.length % 8 !== 0) buf.push(0); };
    for (let i = 0; i < 80; i++) buf.push(0);

    pad8();
    const offsetFlags = buf.length;
    for (let i = 0; i < flags.length; i++) buf.push(flags[i]);

    pad8();
    const offsetClusters = buf.length;
    const clusterBytes = new Uint8Array(clusters.buffer);
    for (let i = 0; i < clusterBytes.length; i++) buf.push(clusterBytes[i]);

    pad8();
    const offsetScaleInputs = buf.length;
    const scaleBytes = new Uint8Array(scaleInputs.buffer);
    for (let i = 0; i < scaleBytes.length; i++) buf.push(scaleBytes[i]);

    pad8();
    const offsetEdges = buf.length;
    const edgesU32 = new Uint32Array(edges);
    const edgeBytes = new Uint8Array(edgesU32.buffer);
    for (let i = 0; i < edgeBytes.length; i++) buf.push(edgeBytes[i]);

    pad8();
    const offsetEdgeWeights = buf.length;
    const weightsF32 = new Float32Array(edgeWeights);
    const weightBytes = new Uint8Array(weightsF32.buffer);
    for (let i = 0; i < weightBytes.length; i++) buf.push(weightBytes[i]);

    pad8();
    const offsetAdj = buf.length;
    const adjOffBytes = new Uint8Array(adjOffsets.buffer);
    for (let i = 0; i < adjOffBytes.length; i++) buf.push(adjOffBytes[i]);
    const adjTgtBytes = new Uint8Array(adjTargets.buffer);
    for (let i = 0; i < adjTgtBytes.length; i++) buf.push(adjTgtBytes[i]);

    pad8();
    const offsetFwd = buf.length;
    const fwdOffBytes = new Uint8Array(fwdOffsets.buffer);
    for (let i = 0; i < fwdOffBytes.length; i++) buf.push(fwdOffBytes[i]);
    const fwdTgtBytes = new Uint8Array(fwdTargets.buffer);
    for (let i = 0; i < fwdTgtBytes.length; i++) buf.push(fwdTgtBytes[i]);

    pad8();
    const offsetBwd = buf.length;
    const bwdOffBytes = new Uint8Array(bwdOffsets.buffer);
    for (let i = 0; i < bwdOffBytes.length; i++) buf.push(bwdOffBytes[i]);
    const bwdTgtBytes = new Uint8Array(bwdTargets.buffer);
    for (let i = 0; i < bwdTgtBytes.length; i++) buf.push(bwdTgtBytes[i]);

    pad8();
    const offsetNodeTags = buf.length;
    const nTagOffBytes = new Uint8Array(nodeTagOffsets.buffer);
    for (let i = 0; i < nTagOffBytes.length; i++) buf.push(nTagOffBytes[i]);
    const nTagIdBytes = new Uint8Array(nodeTagIds.buffer);
    for (let i = 0; i < nTagIdBytes.length; i++) buf.push(nTagIdBytes[i]);

    pad8();
    const offsetTagDict = buf.length;
    const tagOffBytes = new Uint8Array(tagOffsets.buffer);
    for (let i = 0; i < tagOffBytes.length; i++) buf.push(tagOffBytes[i]);
    const tagLenU32 = new Uint32Array([tagPayload.length]);
    const tagLenBytes = new Uint8Array(tagLenU32.buffer);
    for (let i = 0; i < tagLenBytes.length; i++) buf.push(tagLenBytes[i]);
    for (let i = 0; i < tagPayload.length; i++) buf.push(tagPayload[i]);

    pad8();
    const offsetPaths = buf.length;
    const pathOffBytes = new Uint8Array(pathOffsets.buffer);
    for (let i = 0; i < pathOffBytes.length; i++) buf.push(pathOffBytes[i]);
    const pathLenU32 = new Uint32Array([pathPayload.length]);
    const pathLenBytes = new Uint8Array(pathLenU32.buffer);
    for (let i = 0; i < pathLenBytes.length; i++) buf.push(pathLenBytes[i]);
    for (let i = 0; i < pathPayload.length; i++) buf.push(pathPayload[i]);

    pad8();
    const offsetTimes = buf.length;
    const timesU32 = new Uint32Array(times);
    const timeBytes = new Uint8Array(timesU32.buffer);
    for (let i = 0; i < timeBytes.length; i++) buf.push(timeBytes[i]);
    pad8();

    const arrayBuffer = new Uint8Array(buf).buffer;
    const u8 = new Uint8Array(arrayBuffer);
    const u32 = new Uint32Array(arrayBuffer);

    u8[0] = 66; u8[1] = 71; u8[2] = 82; u8[3] = 80;
    u32[1] = 3; // version 3
    u32[2] = nodeCount;
    u32[3] = edgeCount;
    u32[4] = uniqueTags.length;
    u32[5] = nodeTagIdsList.length;
    u32[6] = offsetFlags;
    u32[7] = offsetClusters;
    u32[8] = offsetScaleInputs;
    u32[9] = offsetEdges;
    u32[10] = offsetEdgeWeights;
    u32[11] = offsetAdj;
    u32[12] = offsetFwd;
    u32[13] = offsetBwd;
    u32[14] = offsetNodeTags;
    u32[15] = offsetTagDict;
    u32[16] = offsetPaths;
    u32[17] = offsetTimes;

    return arrayBuffer;
  }

  it("decodes binary graph snapshot correctly", () => {
    const nodes: GraphNodeMeta[] = [
      {
        path: "note-a.md",
        tags: ["tag1"],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        is_unresolved: false,
        cluster: 0,
        leaf_kind: null,
      },
      {
        path: "note-b.md",
        tags: ["tag1", "tag2"],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        is_unresolved: false,
        cluster: 0,
        leaf_kind: null,
      },
      {
        path: "tag1",
        tags: [],
        is_attachment: false,
        is_tag: true,
        is_folder: false,
        is_unresolved: false,
        cluster: 0,
        leaf_kind: null,
      },
    ];
    const edges = [0, 2, 1, 2, 0, 1];
    const weights = [1.0, 2.0, 3.5];

    const buffer = createTestBinarySnapshot(nodes, edges, weights);
    const decoded = decodeBinaryGraphSnapshot(buffer);

    expect(decoded.node_count).toBe(3);
    expect(decoded.nodes).toEqual(nodes);
    expect(Array.from(decoded.edges as Uint32Array)).toEqual(edges);
    expect(Array.from(decoded.edge_weights as Float32Array)).toEqual(weights);
  });

  it("preserves folder node metadata", () => {
    const nodes: GraphNodeMeta[] = [
      {
        path: "note.md",
        tags: [],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        cluster: 0,
      },
      {
        path: "Projects",
        tags: [],
        is_attachment: false,
        is_tag: false,
        is_folder: true,
        cluster: 0,
      },
    ];
    const data = snapshotToGraphData(
      decodeBinaryGraphSnapshot(createTestBinarySnapshot(nodes, [0, 1], [5])),
    );
    expect(data.isFolder).toEqual([false, true]);
  });

  it("colors folder nodes with the note hue", () => {
    const colors = buildColorArray([0, 1], {
      colors: FALLBACK_COLORS,
      isTag: [false, false],
      paths: ["note.md", "Projects"],
      attach: [false, false],
      tags: [[], []],
    });
    expect(colors[3]).toBeCloseTo(FALLBACK_COLORS.note[0]);
    expect(colors[4]).toBeCloseTo(FALLBACK_COLORS.note[1]);
    expect(colors[5]).toBeCloseTo(FALLBACK_COLORS.note[2]);
  });

  it("throws error on invalid magic bytes", () => {
    const buffer = new ArrayBuffer(80);
    expect(() => decodeBinaryGraphSnapshot(buffer)).toThrow(
      "Invalid graph snapshot binary format (bad magic)",
    );
  });

  it("snapshotToGraphData processes decoded binary snapshot without reallocation", () => {
    const nodes: GraphNodeMeta[] = [
      {
        path: "a.md",
        tags: ["t"],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        cluster: 1,
      },
      {
        path: "b.md",
        tags: [],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        cluster: 1,
      },
    ];
    const edges = [0, 1];
    const weights = [2.5];

    const buffer = createTestBinarySnapshot(nodes, edges, weights);
    const decoded = decodeBinaryGraphSnapshot(buffer);
    const graphData = snapshotToGraphData(decoded);

    expect(graphData.paths).toEqual(["a.md", "b.md"]);
    expect(graphData.clusterCount).toBe(1);
    expect(graphData.adj[0]).toEqual([1]);
    expect(graphData.adj[1]).toEqual([0]);
    expect(graphData.scaleInputs[0]).toBe(1);
    expect(graphData.scaleInputs[1]).toBe(1);
    // Ensure typed arrays were used directly
    expect(graphData.edges).toBe(decoded.edges);
    expect(graphData.edgeWeights).toBe(decoded.edge_weights);
  });

  it("decodes the version 3 columnar snapshot without reallocation", () => {
    const nodeCount = 2;
    const edgeCount = 1;
    const uniqueTags = ["tag1", "tag2"];

    const buf: number[] = [];
    const pad8 = () => {
      while (buf.length % 8 !== 0) buf.push(0);
    };

    for (let i = 0; i < 80; i++) buf.push(0);

    pad8();
    const offsetFlags = buf.length;
    buf.push(0);
    buf.push(2);

    pad8();
    const offsetClusters = buf.length;
    buf.push(0, 0, 0, 0, 0, 0, 0, 0);

    pad8();
    const offsetScaleInputs = buf.length;
    const f32Buf = new Float32Array([1.0, 1.0]);
    const f32Bytes = new Uint8Array(f32Buf.buffer);
    for (let i = 0; i < f32Bytes.length; i++) buf.push(f32Bytes[i]);

    pad8();
    const offsetEdges = buf.length;
    buf.push(0, 0, 0, 0, 1, 0, 0, 0);

    pad8();
    const offsetEdgeWeights = buf.length;
    const wBuf = new Float32Array([2.5]);
    const wBytes = new Uint8Array(wBuf.buffer);
    for (let i = 0; i < wBytes.length; i++) buf.push(wBytes[i]);

    pad8();
    const offsetAdj = buf.length;
    buf.push(0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0);
    buf.push(1, 0, 0, 0, 0, 0, 0, 0);

    pad8();
    const offsetFwd = buf.length;
    buf.push(0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0);
    buf.push(1, 0, 0, 0);

    pad8();
    const offsetBwd = buf.length;
    buf.push(0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0);
    buf.push(0, 0, 0, 0);

    pad8();
    const offsetNodeTags = buf.length;
    buf.push(0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0);
    buf.push(0, 0, 0, 0, 1, 0, 0, 0);

    pad8();
    const offsetTagDict = buf.length;
    buf.push(0, 0, 0, 0, 4, 0, 0, 0, 8, 0, 0, 0);
    buf.push(8, 0, 0, 0);
    const tagBytes = new TextEncoder().encode("tag1tag2");
    for (let i = 0; i < tagBytes.length; i++) buf.push(tagBytes[i]);

    pad8();
    const offsetPaths = buf.length;
    buf.push(0, 0, 0, 0, 4, 0, 0, 0, 8, 0, 0, 0);
    buf.push(8, 0, 0, 0);
    const pathBytes = new TextEncoder().encode("a.mdb.md");
    for (let i = 0; i < pathBytes.length; i++) buf.push(pathBytes[i]);

    pad8();
    const offsetTimes = buf.length;
    buf.push(0, 0, 0, 0, 0, 0, 0, 0);

    const arrayBuffer = new Uint8Array(buf).buffer;
    const u8 = new Uint8Array(arrayBuffer);
    const u32 = new Uint32Array(arrayBuffer);

    u8[0] = 66; u8[1] = 71; u8[2] = 82; u8[3] = 80;
    u32[1] = 3;
    u32[2] = nodeCount;
    u32[3] = edgeCount;
    u32[4] = uniqueTags.length;
    u32[5] = 2;
    u32[6] = offsetFlags;
    u32[7] = offsetClusters;
    u32[8] = offsetScaleInputs;
    u32[9] = offsetEdges;
    u32[10] = offsetEdgeWeights;
    u32[11] = offsetAdj;
    u32[12] = offsetFwd;
    u32[13] = offsetBwd;
    u32[14] = offsetNodeTags;
    u32[15] = offsetTagDict;
    u32[16] = offsetPaths;
    u32[17] = offsetTimes;

    const decoded = decodeBinaryGraphSnapshot(arrayBuffer);
    expect(decoded.node_count).toBe(2);
    expect(decoded.precomputedData).toBeDefined();

    const data = snapshotToGraphData(decoded);
    expect(data.paths).toEqual(["a.md", "b.md"]);
    expect(data.isFolder).toEqual([false, true]);
    expect(data.tags).toEqual([["tag1"], ["tag2"]]);
    expect(data.adj[0]).toEqual([1]);
    expect(data.adj[1]).toEqual([0]);
    expect(data.forwardAdj?.[0]).toEqual([1]);
    expect(data.backwardAdj?.[1]).toEqual([0]);
    expect(data.scaleInputs[0]).toBe(1.0);
    expect(data.scaleInputs[1]).toBe(1.0);
  });
});
