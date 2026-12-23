import { describe, expect, it } from "vitest";
import {
  decodeGraphSessionOpen,
  decodeGraphSessionStep,
  OPEN_HEADER_BYTES,
  STEP_HEADER_BYTES,
} from "./graphSessionWire";

function encodeOpenHeader(opts: {
  magic?: string;
  version?: number;
  nodeCount: number;
  edgeCount: number;
  revisionHash: bigint;
  alpha: number;
  settled: boolean;
  unchanged: boolean;
  localRootIdx: number;
}): Uint8Array {
  const buf = new Uint8Array(OPEN_HEADER_BYTES);
  const magic = opts.magic ?? "BGS1";
  for (let i = 0; i < 4; i++) buf[i] = magic.charCodeAt(i);
  const view = new DataView(buf.buffer);
  view.setUint32(4, opts.version ?? 2, true);
  view.setUint32(8, opts.nodeCount, true);
  view.setUint32(12, opts.edgeCount, true);
  view.setBigUint64(16, opts.revisionHash, true);
  view.setFloat32(24, opts.alpha, true);
  buf[28] = opts.settled ? 1 : 0;
  buf[29] = opts.unchanged ? 1 : 0;
  view.setUint16(30, 0, true);
  view.setInt32(32, opts.localRootIdx, true);
  return buf;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function f32Bytes(values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setFloat32(i * 4, v, true));
  return out;
}

function u32Bytes(values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);
  values.forEach((v, i) => view.setUint32(i * 4, v, true));
  return out;
}

function classicTrailer(visibleNotes = 0): Uint8Array {
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  out[0] = 0; // classic
  out[1] = 0; // folders
  view.setUint32(4, visibleNotes, true);
  return out;
}

function pathBytes(paths: string[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  for (const p of paths) {
    const b = enc.encode(p);
    const len = new Uint8Array(2);
    new DataView(len.buffer).setUint16(0, b.byteLength, true);
    chunks.push(len, b);
  }
  return concatBytes(chunks);
}

describe("graphSessionWire", () => {
  it("decodes a full BGS1 payload with flags, adjacency, reveal, and utf-8 paths", () => {
    const header = encodeOpenHeader({
      nodeCount: 3,
      edgeCount: 2,
      revisionHash: 0x123456789abcdef0n,
      alpha: 0.42,
      settled: false,
      unchanged: false,
      localRootIdx: 1,
    });
    const positions = f32Bytes([1, 2, 3, 4, 5, 6]);
    const sizes = f32Bytes([10, 12, 8]);
    const landmarkScores = f32Bytes([0.9, 0.5, 0.1]);
    const revealTimes = u32Bytes([0, 1700000000, 1700000500]);
    const clusters = u32Bytes([0, 1, 1]);
    const edges = u32Bytes([0, 1, 1, 2]);
    const colorGroupIndices = new Uint8Array([0, 255, 2]);
    // node 0: markdown (1 << 4)
    // node 1: tag (1) | canvas (2 << 4)
    // node 2: folder (2) | attachment (4) | unresolved (8) | calendar (5 << 4)
    const nodeFlags = new Uint8Array([1 << 4, 1 | (2 << 4), 2 | 4 | 8 | (5 << 4)]);
    const edgeFlags = new Uint8Array([0, 1 | 2]);
    const paths = pathBytes(["notes/α.md", "tag/work", "attachments/img.png"]);

    const buf = concatBytes([
      header,
      positions,
      sizes,
      landmarkScores,
      revealTimes,
      clusters,
      edges,
      colorGroupIndices,
      nodeFlags,
      edgeFlags,
      paths,
      classicTrailer(),
    ]);

    const decoded = decodeGraphSessionOpen(buf);
    expect(decoded.unchanged).toBe(false);
    if (decoded.unchanged) return;

    expect(decoded.nodeCount).toBe(3);
    expect(decoded.edgeCount).toBe(2);
    expect(decoded.revisionHash).toBe(0x123456789abcdef0n);
    expect(decoded.alpha).toBeCloseTo(0.42, 5);
    expect(decoded.settled).toBe(false);
    expect(decoded.localRootIdx).toBe(1);
    expect(Array.from(decoded.positions)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Array.from(decoded.sizes)).toEqual([10, 12, 8]);
    expect(Array.from(decoded.landmarkScores)).toEqual([
      expect.closeTo(0.9, 5),
      expect.closeTo(0.5, 5),
      expect.closeTo(0.1, 5),
    ]);
    expect(decoded.reveal[0]).toBe(Infinity);
    expect(decoded.reveal[1]).toBe(1700000000);
    expect(decoded.reveal[2]).toBe(1700000500);
    expect(Array.from(decoded.clusters)).toEqual([0, 1, 1]);
    expect(Array.from(decoded.edges)).toEqual([0, 1, 1, 2]);
    expect(Array.from(decoded.colorGroupIndices)).toEqual([0, 255, 2]);
    expect(decoded.isTag).toEqual([false, true, false]);
    expect(decoded.isFolder).toEqual([false, false, true]);
    expect(decoded.isAttachment).toEqual([false, false, true]);
    expect(decoded.isUnresolved).toEqual([false, false, true]);
    expect(decoded.leafKinds).toEqual(["markdown", "canvas", "calendar"]);
    expect(Array.from(decoded.edgeFolders)).toEqual([0, 1]);
    expect(Array.from(decoded.edgeDuplicates)).toEqual([0, 1]);
    expect(decoded.paths).toEqual(["notes/α.md", "tag/work", "attachments/img.png"]);
    expect(decoded.adj).toEqual([[1], [0, 2], [1]]);
    expect(decoded.edgeAdj).toEqual([[0], [0, 1], [1]]);
    expect(decoded.forwardAdj).toEqual([[1], [2], []]);
    expect(decoded.effectiveMode).toBe("classic");
    expect(decoded.lens).toBe("folders");
    expect(decoded.map).toBeNull();

    // Verify positions is owned (mutating decoded does not mutate source buf)
    decoded.positions[0] = 999;
    expect(new DataView(buf.buffer).getFloat32(OPEN_HEADER_BYTES, true)).toBe(1);
  });

  it("decodes a Map BGS1 v2 payload with area manifest and link weights", () => {
    const header = encodeOpenHeader({
      nodeCount: 2,
      edgeCount: 1,
      revisionHash: 9n,
      alpha: 0,
      settled: true,
      unchanged: false,
      localRootIdx: -1,
    });
    const trailer = concatBytes([
      new Uint8Array([1, 0, 0, 0]), // mode map, lens folders, reserved
      u32Bytes([7]), // visible notes
      u32Bytes([1]), // link count
      u32Bytes([3]), // link weight
      pathBytes([""]),
      pathBytes(["Root"]),
      u32Bytes([1]),
      new Uint8Array([1, 0]), // root: provenance 1, 0 tags
      pathBytes(["work"]),
      pathBytes(["work"]),
      u32Bytes([4]),
      new Uint8Array([0, 1]), // work: provenance 0, 1 tag
      pathBytes(["work"]),
    ]);
    const buf = concatBytes([
      header,
      f32Bytes([0, 0, 10, 10]),
      f32Bytes([12, 20]),
      f32Bytes([2, 4]),
      u32Bytes([0, 0]),
      u32Bytes([0, 1]),
      u32Bytes([0, 1]),
      new Uint8Array([255, 255]),
      new Uint8Array([2, 2]),
      new Uint8Array([0]),
      pathBytes(["Root", "work"]),
      trailer,
    ]);
    const decoded = decodeGraphSessionOpen(buf);
    expect(decoded.unchanged).toBe(false);
    if (decoded.unchanged) return;
    expect(decoded.effectiveMode).toBe("map");
    expect(decoded.lens).toBe("folders");
    expect(decoded.map).not.toBeNull();
    expect(decoded.map?.visibleNotes).toBe(7);
    expect(Array.from(decoded.map?.edgeWeights ?? [])).toEqual([3]);
    expect(decoded.map?.areas).toEqual([
      { key: "", label: "Root", memberCount: 1, provenance: 1, topTags: [] },
      {
        key: "work",
        label: "work",
        memberCount: 4,
        provenance: 0,
        topTags: ["work"],
      },
    ]);
  });

  it("decodes an unchanged BGS1 payload with owned positions", () => {
    const header = encodeOpenHeader({
      nodeCount: 2,
      edgeCount: 0,
      revisionHash: 42n,
      alpha: 0.001,
      settled: true,
      unchanged: true,
      localRootIdx: -1,
    });
    const buf = concatBytes([header, f32Bytes([10, 20, 30, 40])]);
    const decoded = decodeGraphSessionOpen(buf);
    expect(decoded.unchanged).toBe(true);
    expect(decoded.settled).toBe(true);
    expect(decoded.localRootIdx).toBe(-1);
    expect(Array.from(decoded.positions)).toEqual([10, 20, 30, 40]);

    decoded.positions[0] = -1;
    expect(new DataView(buf.buffer).getFloat32(OPEN_HEADER_BYTES, true)).toBe(10);
  });

  it("decodes a BGST step payload with owned positions", () => {
    const buf = new Uint8Array(STEP_HEADER_BYTES + 16);
    buf.set([66, 71, 83, 84], 0); // "BGST"
    const view = new DataView(buf.buffer);
    view.setUint32(4, 2, true);
    view.setFloat32(8, 0.25, true);
    buf[12] = 1;
    view.setFloat32(16, 1.5, true);
    view.setFloat32(20, -2.5, true);
    view.setFloat32(24, 3.5, true);
    view.setFloat32(28, 4.5, true);

    const step = decodeGraphSessionStep(buf);
    expect(step.nodeCount).toBe(2);
    expect(step.alpha).toBeCloseTo(0.25, 5);
    expect(step.settled).toBe(true);
    expect(Array.from(step.positions)).toEqual([1.5, -2.5, 3.5, 4.5]);

    step.positions[0] = 777;
    expect(view.getFloat32(16, true)).toBe(1.5);
  });

  it("rejects bad magic or version", () => {
    const badMagic = encodeOpenHeader({
      magic: "NOPE",
      nodeCount: 0,
      edgeCount: 0,
      revisionHash: 0n,
      alpha: 0,
      settled: true,
      unchanged: true,
      localRootIdx: -1,
    });
    expect(() => decodeGraphSessionOpen(badMagic)).toThrow(/magic/);

    const badVersion = encodeOpenHeader({
      version: 3,
      nodeCount: 0,
      edgeCount: 0,
      revisionHash: 0n,
      alpha: 0,
      settled: true,
      unchanged: true,
      localRootIdx: -1,
    });
    expect(() => decodeGraphSessionOpen(badVersion)).toThrow(/version/);

    const badStep = new Uint8Array(STEP_HEADER_BYTES);
    badStep.set([88, 88, 88, 88], 0);
    expect(() => decodeGraphSessionStep(badStep)).toThrow(/magic/);
  });
});
