import { describe, it, expect } from "vitest";
import { decodeBinaryGraphSnapshot, snapshotToGraphData } from "./graphData";
import type { GraphNodeMeta } from "../types";
import { buildColorArray, FALLBACK_COLORS } from "./themeColors";

describe("decodeBinaryGraphSnapshot", () => {
  function createTestBinarySnapshot(
    nodes: GraphNodeMeta[],
    edges: number[],
    edgeWeights: number[],
  ): ArrayBuffer {
    const jsonStr = JSON.stringify(nodes);
    const jsonBytes = new TextEncoder().encode(jsonStr);
    const edgeCount = Math.floor(edges.length / 2);
    const padBytes = (4 - (jsonBytes.length % 4)) % 4;
    const totalSize =
      24 +
      jsonBytes.length +
      padBytes +
      edges.length * 4 +
      edgeWeights.length * 4;

    const buffer = new ArrayBuffer(totalSize);
    const u8 = new Uint8Array(buffer);
    const u32 = new Uint32Array(buffer);
    const f32 = new Float32Array(buffer);

    // Magic "BGRP"
    u8[0] = 66;
    u8[1] = 71;
    u8[2] = 82;
    u8[3] = 80;

    u32[1] = 1; // version
    u32[2] = nodes.length; // node_count
    u32[3] = edgeCount; // edge_count
    u32[4] = jsonBytes.length; // json_meta_len
    u32[5] = padBytes; // pad_bytes

    u8.set(jsonBytes, 24);
    // padding bytes are naturally 0

    const edgesStart = 24 + jsonBytes.length + padBytes;
    const edgesOffsetU32 = edgesStart / 4;
    for (let i = 0; i < edges.length; i++) {
      u32[edgesOffsetU32 + i] = edges[i];
    }

    const weightsStart = edgesStart + edges.length * 4;
    const weightsOffsetF32 = weightsStart / 4;
    for (let i = 0; i < edgeWeights.length; i++) {
      f32[weightsOffsetF32 + i] = edgeWeights[i];
    }

    return buffer;
  }

  it("decodes binary graph snapshot correctly", () => {
    const nodes: GraphNodeMeta[] = [
      {
        path: "note-a.md",
        tags: ["tag1"],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        cluster: 0,
      },
      {
        path: "note-b.md",
        tags: ["tag1", "tag2"],
        is_attachment: false,
        is_tag: false,
        is_folder: false,
        cluster: 0,
      },
      {
        path: "tag1",
        tags: [],
        is_attachment: false,
        is_tag: true,
        is_folder: false,
        cluster: 0,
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
      mode: "single",
      isTag: [false, false],
      isFolder: [false, true],
      paths: ["note.md", "Projects"],
      attach: [false, false],
      cluster: new Uint32Array(2),
      clusterCount: 1,
      tags: [[], []],
    });
    expect(colors[3]).toBeCloseTo(FALLBACK_COLORS.note[0]);
    expect(colors[4]).toBeCloseTo(FALLBACK_COLORS.note[1]);
    expect(colors[5]).toBeCloseTo(FALLBACK_COLORS.note[2]);
  });

  it("throws error on invalid magic bytes", () => {
    const buffer = new ArrayBuffer(32);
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

  it("decodes version 2 zero-copy columnar snapshot instantly", () => {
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

    const arrayBuffer = new Uint8Array(buf).buffer;
    const u8 = new Uint8Array(arrayBuffer);
    const u32 = new Uint32Array(arrayBuffer);

    u8[0] = 66; u8[1] = 71; u8[2] = 82; u8[3] = 80;
    u32[1] = 2;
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
