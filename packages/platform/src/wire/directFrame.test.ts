import { describe, expect, it } from "vitest";
import {
  answerDirectRequest,
  decodeDirectFrame,
  DIRECT_FRAME_HAS_BINARY,
  DIRECT_FRAME_HAS_JSON,
  DIRECT_FRAME_HEADER_BYTES,
  DIRECT_FRAME_MAGIC,
  DIRECT_FRAME_VERSION,
  DirectFrameKind,
  encodeDirectBinaryBodyResponse,
  encodeDirectBinaryResponse,
  encodeDirectError,
  encodeDirectEvent,
  encodeDirectFrame,
  encodeDirectRequest,
  encodeDirectResponse,
  isDirectFrame,
  salvageFrameHeader,
  type DirectCoreSurface,
} from "./directFrame";

function makeSurface(): DirectCoreSurface {
  return {
    async invokeCoded(command, args) {
      if (command === "fail_conflict") {
        return {
          ok: false,
          error: { code: "conflict", message: "stale rev" },
        };
      }
      if (command === "fail_validation") {
        return {
          ok: false,
          error: { code: "validation", message: "bad args" },
        };
      }
      if (command === "panic_now") {
        throw new Error("kaboom from handler");
      }
      return { ok: true, value: { command, args } };
    },
    async invokeBinary(command) {
      return new TextEncoder().encode(`bin:${command}`);
    },
    async invokeBytesCoded(command, args, bytes) {
      return { ok: true, value: { command, args, len: bytes.byteLength } };
    },
    async invokeBinaryBody(command, args) {
      if (command === "open_note_bundle") {
        return {
          ok: true,
          value: {
            metadata: { rev: "r42", path: args.path },
            body: new TextEncoder().encode("# Body\n"),
          },
        };
      }
      return {
        ok: false,
        error: { code: "unknown_command", message: `Unknown command: ${command}` },
      };
    },
  };
}

describe("v5 direct frame header and codec", () => {
  it("encodes the exact 32-byte little-endian v5 header layout", () => {
    const json = new TextEncoder().encode('{"command":"boot"}');
    const binary = new Uint8Array([0xaa, 0xbb]);
    const frame = encodeDirectFrame(
      DirectFrameKind.Request,
      0x01020304,
      0x11121314,
      0x21222324,
      json,
      binary,
    );
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    expect(frame.byteLength).toBe(32 + 18 + 2);
    expect(view.getUint32(0, true)).toBe(DIRECT_FRAME_MAGIC);
    expect(view.getUint8(4)).toBe(DIRECT_FRAME_VERSION);
    expect(view.getUint8(4)).toBe(5);
    expect(view.getUint8(5)).toBe(DirectFrameKind.Request);
    expect(view.getUint8(6)).toBe(
      DIRECT_FRAME_HAS_BINARY | DIRECT_FRAME_HAS_JSON,
    );
    expect(view.getUint8(7)).toBe(0);
    expect(view.getUint32(8, true)).toBe(0x01020304);
    expect(view.getUint32(12, true)).toBe(0x11121314);
    expect(view.getUint32(16, true)).toBe(0x21222324);
    expect(view.getUint32(20, true)).toBe(18);
    expect(view.getUint32(24, true)).toBe(2);
    expect(view.getUint32(28, true)).toBe(0);
    expect(isDirectFrame(frame)).toBe(true);
  });

  it("round-trips json, bulk binary (zero JSON bytes), binary-body, error, and event frames", () => {
    const jsonReply = decodeDirectFrame(
      encodeDirectResponse(42, 7, 9, { ok: 1 }),
    );
    expect(jsonReply.kind).toBe(DirectFrameKind.Response);
    expect(jsonReply.flags).toBe(DIRECT_FRAME_HAS_JSON);
    expect(jsonReply.requestId).toBe(42);
    expect(jsonReply.coreInstanceId).toBe(7);
    expect(jsonReply.vaultEpoch).toBe(9);
    expect(jsonReply.json).toEqual({ ok: 1 });
    expect(jsonReply.binary.byteLength).toBe(0);

    const binReply = decodeDirectFrame(
      encodeDirectBinaryResponse(42, 7, 9, new Uint8Array([1, 2, 3, 4])),
    );
    expect(binReply.flags).toBe(DIRECT_FRAME_HAS_BINARY);
    expect(binReply.json).toBeNull();
    expect(Array.from(binReply.binary)).toEqual([1, 2, 3, 4]);
    expect(binReply.binary.byteOffset).toBe(DIRECT_FRAME_HEADER_BYTES);

    const bodyReply = decodeDirectFrame(
      encodeDirectBinaryBodyResponse(
        42,
        7,
        9,
        { rev: "r1" },
        new TextEncoder().encode("# Hello\n"),
      ),
    );
    expect(bodyReply.flags).toBe(
      DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY,
    );
    expect(bodyReply.json).toEqual({ rev: "r1" });
    expect(new TextDecoder().decode(bodyReply.binary)).toBe("# Hello\n");

    const errReply = decodeDirectFrame(
      encodeDirectError(42, 7, 9, "conflict", "stale"),
    );
    expect(errReply.kind).toBe(DirectFrameKind.Error);
    expect(errReply.json).toEqual({ code: "conflict", message: "stale" });

    const ev = decodeDirectFrame(
      encodeDirectEvent(7, 9, "vault::stage", { stage: "ready" }),
    );
    expect(ev.kind).toBe(DirectFrameKind.Event);
    expect(ev.requestId).toBe(0);
    expect(ev.coreInstanceId).toBe(7);
    expect(ev.vaultEpoch).toBe(9);
    expect(ev.json).toEqual({
      event: "vault::stage",
      payload: { stage: "ready" },
    });
  });

  it("rejects v4 frames and every malformed header condition", () => {
    const valid = () => encodeDirectRequest(17, "boot", {}, 3, 5);

    const v4 = valid();
    v4[4] = 4;
    expect(isDirectFrame(v4)).toBe(false);
    expect(() => decodeDirectFrame(v4)).toThrow(/version/);
    expect(salvageFrameHeader(v4)).toEqual({
      requestId: 17,
      coreInstanceId: 3,
      vaultEpoch: 5,
    });

    const badMagic = valid();
    badMagic[0] = 0;
    expect(() => decodeDirectFrame(badMagic)).toThrow(/magic/);
    expect(salvageFrameHeader(badMagic)).toEqual({
      requestId: 0,
      coreInstanceId: 0,
      vaultEpoch: 0,
    });

    const badKind = valid();
    badKind[5] = 99;
    expect(() => decodeDirectFrame(badKind)).toThrow(/kind/);

    const badFlags = valid();
    badFlags[6] |= 0x80;
    expect(() => decodeDirectFrame(badFlags)).toThrow(/flags/);

    const reserved1 = valid();
    reserved1[7] = 1;
    expect(() => decodeDirectFrame(reserved1)).toThrow(/reserved/);

    const reserved2 = valid();
    reserved2[31] = 1;
    expect(() => decodeDirectFrame(reserved2)).toThrow(/reserved/);

    const missingJsonFlag = valid();
    missingJsonFlag[6] &= ~DIRECT_FRAME_HAS_JSON;
    expect(() => decodeDirectFrame(missingJsonFlag)).toThrow(/HAS_JSON/);

    const emptyWithJsonFlag = encodeDirectFrame(
      DirectFrameKind.Response,
      1,
      2,
      3,
    );
    emptyWithJsonFlag[6] |= DIRECT_FRAME_HAS_JSON;
    expect(() => decodeDirectFrame(emptyWithJsonFlag)).toThrow(/HAS_JSON/);

    const missingBinFlag = encodeDirectRequest(
      1,
      "save_attachment_bytes",
      {},
      2,
      3,
      new Uint8Array([1]),
    );
    missingBinFlag[6] &= ~DIRECT_FRAME_HAS_BINARY;
    expect(() => decodeDirectFrame(missingBinFlag)).toThrow(/HAS_BINARY/);

    const trailing = new Uint8Array(valid().byteLength + 1);
    trailing.set(valid());
    expect(() => decodeDirectFrame(trailing)).toThrow(/mismatch/);

    expect(() => decodeDirectFrame(valid().subarray(0, valid().byteLength - 1))).toThrow(
      /mismatch/,
    );

    const invalidUtf8 = encodeDirectFrame(
      DirectFrameKind.Request,
      1,
      2,
      3,
      new Uint8Array([0xff, 0xfe]),
    );
    expect(() => decodeDirectFrame(invalidUtf8)).toThrow(/UTF-8/);
  });

  it("enforces payload limits for JSON and binary sections", () => {
    const limits = { maxJsonBytes: 16, maxBinaryBytes: 8 };
    const bigJson = encodeDirectRequest(
      9,
      "very_long_command_name",
      undefined,
      1,
      2,
    );
    expect(() => decodeDirectFrame(bigJson, limits)).toThrow(/JSON payload exceeds limit/);

    const bigBin = encodeDirectRequest(9, "x", undefined, 1, 2, new Uint8Array(9));
    expect(() => decodeDirectFrame(bigBin, limits)).toThrow(
      /binary payload exceeds limit/,
    );
  });
});

describe("JS reference oracle parity", () => {
  it("matches Rust behavior for success, errors, panic, byte input, bulk, binary-body, and identity echo", async () => {
    const surface = makeSurface();
    const opts = {
      binaryCommands: new Set(["get_vault_tree"]),
      binaryBodyCommands: new Set(["open_note_bundle"]),
      byteCommands: new Set(["save_attachment_bytes"]),
    };

    const ok = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(77, "get_clock_anchor", {}, 11, 3),
        surface,
        opts,
      ),
    );
    expect(ok.kind).toBe(DirectFrameKind.Response);
    expect(ok.requestId).toBe(77);
    expect(ok.coreInstanceId).toBe(11);
    expect(ok.vaultEpoch).toBe(3);

    const conflict = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(78, "fail_conflict", {}, 11, 3),
        surface,
        opts,
      ),
    );
    expect(conflict.kind).toBe(DirectFrameKind.Error);
    expect(conflict.json).toEqual({ code: "conflict", message: "stale rev" });

    const panic = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(79, "panic_now", {}, 11, 3),
        surface,
        opts,
      ),
    );
    expect(panic.kind).toBe(DirectFrameKind.Error);
    expect(panic.json).toEqual({
      code: "internal",
      message: "kaboom from handler",
    });

    const unknownByte = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(80, "not_a_byte_cmd", {}, 11, 3, new Uint8Array([1])),
        surface,
        opts,
      ),
    );
    expect(unknownByte.kind).toBe(DirectFrameKind.Error);
    expect(unknownByte.json).toMatchObject({ code: "unknown_command" });

    const emptyByte = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(81, "save_attachment_bytes", { name: "a.bin" }, 11, 3, new Uint8Array(0)),
        surface,
        opts,
      ),
    );
    expect(emptyByte.kind).toBe(DirectFrameKind.Response);
    expect(emptyByte.json).toMatchObject({ len: 0 });

    const bulk = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(82, "get_vault_tree", {}, 11, 3),
        surface,
        opts,
      ),
    );
    expect(bulk.kind).toBe(DirectFrameKind.Response);
    expect(bulk.flags).toBe(DIRECT_FRAME_HAS_BINARY);
    expect(bulk.json).toBeNull();
    expect(new TextDecoder().decode(bulk.binary)).toBe("bin:get_vault_tree");

    const bundle = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(83, "open_note_bundle", { path: "a.md" }, 11, 3),
        surface,
        opts,
      ),
    );
    expect(bundle.kind).toBe(DirectFrameKind.Response);
    expect(bundle.flags).toBe(
      DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY,
    );
    expect(bundle.json).toEqual({ rev: "r42", path: "a.md" });
    expect(new TextDecoder().decode(bundle.binary)).toBe("# Body\n");

    const nonObjectArgs = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectFrame(
          DirectFrameKind.Request,
          84,
          11,
          3,
          new TextEncoder().encode('{"command":"boot","args":[1,2]}'),
        ),
        surface,
        opts,
      ),
    );
    expect(nonObjectArgs.kind).toBe(DirectFrameKind.Error);
    expect(nonObjectArgs.json).toMatchObject({ code: "invalid_frame" });

    const overLimit = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(85, "save_attachment_bytes", {}, 11, 3, new Uint8Array(32)),
        surface,
        { ...opts, limits: { maxJsonBytes: 1024, maxBinaryBytes: 16 } },
      ),
    );
    expect(overLimit.kind).toBe(DirectFrameKind.Error);
    expect(overLimit.requestId).toBe(85);
    expect(overLimit.coreInstanceId).toBe(11);
    expect(overLimit.vaultEpoch).toBe(3);
    expect(overLimit.json).toMatchObject({ code: "invalid_frame" });

    const overridden = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(86, "get_clock_anchor", {}, 99, 7),
        surface,
        { ...opts, identity: { coreInstanceId: 99, vaultEpoch: 7 } },
      ),
    );
    expect(overridden.kind).toBe(DirectFrameKind.Response);
    expect(overridden.requestId).toBe(86);
    expect(overridden.coreInstanceId).toBe(99);
    expect(overridden.vaultEpoch).toBe(7);

    const stale = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(87, "get_clock_anchor", {}, 11, 3),
        surface,
        { ...opts, identity: { coreInstanceId: 99, vaultEpoch: 7 } },
      ),
    );
    expect(stale.kind).toBe(DirectFrameKind.Error);
    expect(stale.requestId).toBe(87);
    expect(stale.coreInstanceId).toBe(99);
    expect(stale.vaultEpoch).toBe(7);
    expect(stale.json).toMatchObject({ code: "stale_generation" });

    const bootstrap = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(88, "get_clock_anchor", {}, 0, 0),
        surface,
        { ...opts, identity: { coreInstanceId: 99, vaultEpoch: 7 } },
      ),
    );
    expect(bootstrap.kind).toBe(DirectFrameKind.Response);
    expect(bootstrap.coreInstanceId).toBe(99);
    expect(bootstrap.vaultEpoch).toBe(7);

    const handshake = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(89, "set_vault", { path: "/v" }, 11, 3),
        surface,
        { ...opts, identity: { coreInstanceId: 99, vaultEpoch: 8 } },
      ),
    );
    expect(handshake.kind).toBe(DirectFrameKind.Response);
    expect(handshake.coreInstanceId).toBe(99);
    expect(handshake.vaultEpoch).toBe(8);

    const clearHandshake = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(90, "clear_vault", {}, 11, 3),
        surface,
        { ...opts, identity: { coreInstanceId: 99, vaultEpoch: 9 } },
      ),
    );
    expect(clearHandshake.kind).toBe(DirectFrameKind.Response);
    expect(clearHandshake.requestId).toBe(90);
    expect(clearHandshake.coreInstanceId).toBe(99);
    expect(clearHandshake.vaultEpoch).toBe(9);

    const validation = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectRequest(87, "fail_validation", {}, 11, 3),
        surface,
        opts,
      ),
    );
    expect(validation.kind).toBe(DirectFrameKind.Error);
    expect(validation.requestId).toBe(87);
    expect(validation.json).toEqual({ code: "validation", message: "bad args" });

    const short = decodeDirectFrame(
      await answerDirectRequest(new Uint8Array([1, 2, 3]), surface, opts),
    );
    expect(short.kind).toBe(DirectFrameKind.Error);
    expect(short.requestId).toBe(0);
    expect(short.coreInstanceId).toBe(0);
    expect(short.vaultEpoch).toBe(0);
    expect(short.json).toMatchObject({ code: "invalid_frame" });

    const v4 = encodeDirectRequest(88, "boot", {}, 11, 3);
    v4[4] = 4;
    const wrongVersion = decodeDirectFrame(
      await answerDirectRequest(v4, surface, opts),
    );
    expect(wrongVersion.kind).toBe(DirectFrameKind.Error);
    expect(wrongVersion.requestId).toBe(88);
    expect(wrongVersion.coreInstanceId).toBe(11);
    expect(wrongVersion.vaultEpoch).toBe(3);
    expect(wrongVersion.json).toMatchObject({ code: "invalid_frame" });

    const invalidJson = decodeDirectFrame(
      await answerDirectRequest(
        encodeDirectFrame(
          DirectFrameKind.Request,
          89,
          11,
          3,
          new TextEncoder().encode("{not json"),
        ),
        surface,
        opts,
      ),
    );
    expect(invalidJson.kind).toBe(DirectFrameKind.Error);
    expect(invalidJson.requestId).toBe(89);
    expect(invalidJson.coreInstanceId).toBe(11);
    expect(invalidJson.vaultEpoch).toBe(3);
    expect(invalidJson.json).toMatchObject({ code: "invalid_frame" });
  });
});
