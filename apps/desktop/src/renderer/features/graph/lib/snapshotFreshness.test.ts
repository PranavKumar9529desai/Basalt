import { describe, expect, it } from "vitest";
import { snapshotBytesEqual } from "./snapshotFreshness";

describe("snapshotBytesEqual", () => {
  it("treats identical bytes as unchanged", () => {
    const a = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const b = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(snapshotBytesEqual(a, b)).toBe(true);
  });

  it("detects a single changed byte", () => {
    const a = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const b = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 8]);
    expect(snapshotBytesEqual(a, b)).toBe(false);
  });

  it("detects a changed first byte (word-wise path)", () => {
    const a = new Uint8Array([9, 2, 3, 4, 5, 6, 7, 8]);
    const b = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(snapshotBytesEqual(a, b)).toBe(false);
  });

  it("handles offset views into a pooled buffer", () => {
    const poolA = new Uint8Array([0, 0, 1, 2, 3, 4, 5, 0]);
    const poolB = new Uint8Array([7, 1, 2, 3, 4, 5, 7, 7]);
    const a = poolA.subarray(2, 7);
    const b = poolB.subarray(1, 6);
    expect(snapshotBytesEqual(a, b)).toBe(true);
    b[4] = 99;
    expect(snapshotBytesEqual(a, b)).toBe(false);
  });

  it("rejects different lengths and missing snapshots", () => {
    const a = new Uint8Array([1, 2, 3]);
    expect(snapshotBytesEqual(a, new Uint8Array([1, 2]))).toBe(false);
    expect(snapshotBytesEqual(null, a)).toBe(false);
    expect(snapshotBytesEqual(a, undefined)).toBe(false);
    expect(snapshotBytesEqual(undefined, undefined)).toBe(false);
  });

  it("fast-paths the same array identity", () => {
    const a = new Uint8Array([1, 2, 3]);
    expect(snapshotBytesEqual(a, a)).toBe(true);
  });
});
