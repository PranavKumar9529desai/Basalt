import { describe, expect, it } from "vitest";
import {
  FRAME_HEADER_BYTES,
  FrameKind,
  decodeCommandRequest,
  decodeFrame,
  encodeCommandRequest,
  encodeError,
  encodeFrame,
} from "./frame";

describe("core port frames", () => {
  it("round-trips a command request", () => {
    const frame = decodeFrame(encodeCommandRequest(7, "get_vault_tree"));
    expect(frame.kind).toBe(FrameKind.Request);
    expect(frame.requestId).toBe(7);
    expect(decodeCommandRequest(frame.payload)).toBe("get_vault_tree");
  });

  it("keeps binary payloads byte-exact and reports their length", () => {
    const payload = new Uint8Array([0, 1, 2, 255]);
    const encoded = encodeFrame(FrameKind.Response, 3, payload);
    expect(encoded.byteLength).toBe(FRAME_HEADER_BYTES + payload.byteLength);
    const frame = decodeFrame(encoded);
    expect(frame.requestId).toBe(3);
    expect([...frame.payload]).toEqual([0, 1, 2, 255]);
  });

  it("carries an error message on the error kind", () => {
    const frame = decodeFrame(encodeError(9, "no vault"));
    expect(frame.kind).toBe(FrameKind.Error);
    expect(new TextDecoder().decode(frame.payload)).toBe("no vault");
  });

  it("rejects a frame with foreign magic", () => {
    const bytes = encodeCommandRequest(1, "boot");
    bytes[0] = 0;
    expect(() => decodeFrame(bytes)).toThrow(/magic/);
  });

  it("rejects a truncated header", () => {
    expect(() => decodeFrame(new Uint8Array(4))).toThrow(/too short/);
  });

  it("rejects a payload longer than the buffer", () => {
    const bytes = encodeCommandRequest(1, "boot");
    new DataView(bytes.buffer).setUint32(12, 10_000, true);
    expect(() => decodeFrame(bytes)).toThrow(/exceeds/);
  });

  it("accepts a view with a non-zero byte offset", () => {
    const encoded = encodeCommandRequest(5, "get_graph");
    const padded = new Uint8Array(encoded.byteLength + 8);
    padded.set(encoded, 8);
    const view = padded.subarray(8);
    const frame = decodeFrame(view);
    expect(frame.requestId).toBe(5);
    expect(decodeCommandRequest(frame.payload)).toBe("get_graph");
  });
});
