import { describe, expect, it, vi } from "vitest";
import {
  FRAME_HEADER_BYTES,
  FrameKind,
  answerRequest,
  decodeCommandRequest,
  decodeFrame,
  encodeCommandRequest,
  encodeError,
  encodeFrame,
  resolveCoreBinary,
  type CoreBulkSurface,
  type Frame,
} from "./frame";

describe("core port frames", () => {
  it("round-trips a command request", () => {
    const frame = decodeFrame(encodeCommandRequest(7, "get_vault_tree", 4));
    expect(frame.kind).toBe(FrameKind.Request);
    expect(frame.requestId).toBe(7);
    expect(frame.generation).toBe(4);
    expect(decodeCommandRequest(frame.payload)).toEqual({
      command: "get_vault_tree",
    });
  });

  it("carries the arguments a bulk call was made with", () => {
    const frame = decodeFrame(
      encodeCommandRequest(8, "get_vault_tree", 4, { sortOrder: "name-asc" }),
    );
    expect(decodeCommandRequest(frame.payload)).toEqual({
      command: "get_vault_tree",
      args: { sortOrder: "name-asc" },
    });
  });

  it("keeps an explicit empty argument object distinct from omitted args", () => {
    const explicit = decodeFrame(
      encodeCommandRequest(9, "get_vault_tree", 1, {}),
    );
    expect(decodeCommandRequest(explicit.payload)).toEqual({
      command: "get_vault_tree",
      args: {},
    });
    const omitted = decodeFrame(encodeCommandRequest(10, "get_graph", 1));
    expect(decodeCommandRequest(omitted.payload)).toEqual({
      command: "get_graph",
    });
  });

  it("rejects a request payload that is not a command envelope", () => {
    const payload = new TextEncoder().encode("[]");
    expect(() => decodeCommandRequest(payload)).toThrow(/malformed/);
    const missing = new TextEncoder().encode(JSON.stringify({ args: {} }));
    expect(() => decodeCommandRequest(missing)).toThrow(/missing command/);
    const badArgs = new TextEncoder().encode(
      JSON.stringify({ command: "get_graph", args: 3 }),
    );
    expect(() => decodeCommandRequest(badArgs)).toThrow(/args is not an object/);
  });

  it("carries the generation stamp on the response", () => {
    const frame = decodeFrame(
      encodeFrame(FrameKind.Response, 7, 5, new Uint8Array([1, 2])),
    );
    expect(frame.kind).toBe(FrameKind.Response);
    expect(frame.generation).toBe(5);
    expect([...frame.payload]).toEqual([1, 2]);
  });

  it("keeps binary payloads byte-exact and reports their length", () => {
    const payload = new Uint8Array([0, 1, 2, 255]);
    const encoded = encodeFrame(FrameKind.Response, 3, 1, payload);
    expect(encoded.byteLength).toBe(FRAME_HEADER_BYTES + payload.byteLength);
    const frame = decodeFrame(encoded);
    expect(frame.requestId).toBe(3);
    expect([...frame.payload]).toEqual([0, 1, 2, 255]);
  });

  it("carries an error message on the error kind", () => {
    const frame = decodeFrame(encodeError(9, "no vault", 2));
    expect(frame.kind).toBe(FrameKind.Error);
    expect(frame.generation).toBe(2);
    expect(new TextDecoder().decode(frame.payload)).toBe("no vault");
  });

  it("rejects a frame with foreign magic", () => {
    const bytes = encodeCommandRequest(1, "boot", 0);
    bytes[0] = 0;
    expect(() => decodeFrame(bytes)).toThrow(/magic/);
  });

  it("rejects a truncated header", () => {
    expect(() => decodeFrame(new Uint8Array(4))).toThrow(/too short/);
  });

  it("rejects a payload longer than the buffer", () => {
    const bytes = encodeCommandRequest(1, "boot", 0);
    new DataView(bytes.buffer).setUint32(12, 10_000, true);
    expect(() => decodeFrame(bytes)).toThrow(/exceeds/);
  });

  it("accepts a view with a non-zero byte offset", () => {
    const encoded = encodeCommandRequest(5, "get_graph", 6);
    const padded = new Uint8Array(encoded.byteLength + 8);
    padded.set(encoded, 8);
    const view = padded.subarray(8);
    const frame = decodeFrame(view);
    expect(frame.requestId).toBe(5);
    expect(frame.generation).toBe(6);
    expect(decodeCommandRequest(frame.payload)).toEqual({
      command: "get_graph",
    });
  });
});

function requestFrame(
  command: string,
  args?: Record<string, unknown>,
): Frame {
  return decodeFrame(encodeCommandRequest(11, command, 3, args));
}

function surface(overrides: Partial<CoreBulkSurface> = {}): CoreBulkSurface {
  return {
    cachedBinary: vi.fn(() => null),
    invokeBinary: vi.fn(async () => new Uint8Array([1, 2, 3])),
    ...overrides,
  };
}

describe("answering a request frame in the core", () => {
  it("invokes the handler with the request's args instead of the cache", async () => {
    const core = surface();
    const frame = requestFrame("get_vault_tree", { sortOrder: "name-asc" });

    const answer = await answerRequest(frame, core);

    expect(core.cachedBinary).not.toHaveBeenCalled();
    expect(core.invokeBinary).toHaveBeenCalledWith("get_vault_tree", {
      sortOrder: "name-asc",
    });
    expect(answer.cacheHit).toBe(false);
    const response = decodeFrame(answer.frame);
    expect(response.kind).toBe(FrameKind.Response);
    expect(response.requestId).toBe(11);
    expect(response.generation).toBe(3);
    expect([...response.payload]).toEqual([1, 2, 3]);
  });

  it("serves a parameterless request from the generation-keyed cache", async () => {
    const cached = new Uint8Array([9, 9]);
    const core = surface({ cachedBinary: vi.fn(() => cached) });

    const answer = await answerRequest(requestFrame("get_vault_tree"), core);

    expect(core.invokeBinary).not.toHaveBeenCalled();
    expect(answer.cacheHit).toBe(true);
    expect([...decodeFrame(answer.frame).payload]).toEqual([9, 9]);
  });

  it("falls back to the handler when the cache misses", async () => {
    const core = surface({ cachedBinary: vi.fn(() => null) });
    const answer = await answerRequest(requestFrame("get_graph"), core);
    expect(core.invokeBinary).toHaveBeenCalledWith("get_graph", {});
    expect(answer.cacheHit).toBe(false);
  });

  it("shares the cache policy with the control-channel binary call", async () => {
    const cached = new Uint8Array([4]);
    const core = surface({
      cachedBinary: vi.fn(() => cached),
      invokeBinary: vi.fn(async () => new Uint8Array([5])),
    });

    const plain = await resolveCoreBinary("get_vault_tree", {}, core);
    expect(plain.cacheHit).toBe(true);
    expect([...plain.bytes]).toEqual([4]);

    const ordered = await resolveCoreBinary(
      "get_vault_tree",
      { sortOrder: "modified-desc" },
      core,
    );
    expect(ordered.cacheHit).toBe(false);
    expect(core.invokeBinary).toHaveBeenCalledWith("get_vault_tree", {
      sortOrder: "modified-desc",
    });
    expect([...ordered.bytes]).toEqual([5]);
  });

  it("refuses a frame that is not a request", async () => {
    const frame = decodeFrame(
      encodeFrame(FrameKind.Response, 1, 1, new Uint8Array()),
    );
    await expect(answerRequest(frame, surface())).rejects.toThrow(
      /not a request frame/,
    );
  });

  it("hands the response back as one exact-size frame", async () => {
    const answer = await answerRequest(requestFrame("get_graph"), surface());
    expect(answer.frame.byteLength).toBe(FRAME_HEADER_BYTES + 3);
    expect(answer.frame.buffer.byteLength).toBe(answer.frame.byteLength);
  });
});
