/**
 * Binary frames v4 for the direct renderer ↔ core transport (ADR-0140
 * decisions 9–11), beside the legacy v3 bulk frames in `./frame`.
 *
 * Same 20-byte little-endian header shape, generalized: the JSON section
 * carries the command/args (or the coded result envelope), and an optional
 * raw byte section follows it — bulk responses and attachment uploads move
 * as bytes rather than base64-in-JSON. Error frames carry a coded JSON
 * payload `{ code, message }`, so a frame the core cannot decode gets an
 * error reply.
 *
 * No DOM or Electron imports: the core process bundles this module too.
 */

import {
  FrameKind,
  answerRequest,
  decodeFrame,
  encodeError,
  resolveCoreBinary,
  type CoreBulkSurface,
} from "./frame";

export const DIRECT_FRAME_MAGIC = 0x54534142; // "BAST", same as v3
export const DIRECT_FRAME_VERSION = 4;
export const DIRECT_FRAME_HEADER_BYTES = 20;

export const DirectFrameKind = {
  Request: 1,
  Response: 2,
  Error: 3,
} as const;

export type DirectFrameKindValue =
  (typeof DirectFrameKind)[keyof typeof DirectFrameKind];

/** Flag bit: a raw byte section follows the JSON section. */
export const DIRECT_FRAME_HAS_BINARY = 1;

export interface DirectFrame {
  readonly kind: DirectFrameKindValue;
  readonly flags: number;
  readonly requestId: number;
  readonly generation: number;
  /** Decoded JSON section (request line, result value, or coded error). */
  readonly json: unknown;
  /** Raw byte section; empty unless `DIRECT_FRAME_HAS_BINARY` is set. */
  readonly binary: Uint8Array;
}

export class DirectFrameError extends Error {
  constructor(
    message: string,
    readonly requestId: number,
    readonly generation: number,
  ) {
    super(message);
    this.name = "DirectFrameError";
  }
}

function toBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  return input instanceof ArrayBuffer
    ? new Uint8Array(input)
    : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

/** True when the input opens with the v4 magic+version (safe on any input). */
export function isDirectFrame(input: unknown): boolean {
  if (!(input instanceof ArrayBuffer) && !ArrayBuffer.isView(input)) return false;
  const bytes = toBytes(input as ArrayBuffer | ArrayBufferView);
  if (bytes.byteLength < 6) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    view.getUint32(0, true) === DIRECT_FRAME_MAGIC &&
    view.getUint8(4) === DIRECT_FRAME_VERSION
  );
}

/** Best-effort header salvage for error replies to undecodable frames. */
export function salvageFrameHeader(input: unknown): {
  requestId: number;
  generation: number;
} {
  const fallback = { requestId: 0, generation: 0 };
  if (!(input instanceof ArrayBuffer) && !ArrayBuffer.isView(input)) return fallback;
  const bytes = toBytes(input as ArrayBuffer | ArrayBufferView);
  if (bytes.byteLength < DIRECT_FRAME_HEADER_BYTES) return fallback;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== DIRECT_FRAME_MAGIC) return fallback;
  return { requestId: view.getUint32(8, true), generation: view.getUint32(16, true) };
}

export function encodeDirectFrame(
  kind: DirectFrameKindValue,
  requestId: number,
  generation: number,
  json: Uint8Array,
  binary?: Uint8Array,
): Uint8Array {
  const flags = binary ? DIRECT_FRAME_HAS_BINARY : 0;
  const frame = new Uint8Array(
    DIRECT_FRAME_HEADER_BYTES + json.byteLength + (binary?.byteLength ?? 0),
  );
  const view = new DataView(frame.buffer);
  view.setUint32(0, DIRECT_FRAME_MAGIC, true);
  view.setUint8(4, DIRECT_FRAME_VERSION);
  view.setUint8(5, kind);
  view.setUint8(6, flags);
  view.setUint32(8, requestId >>> 0, true);
  view.setUint32(12, json.byteLength, true);
  view.setUint32(16, generation >>> 0, true);
  frame.set(json, DIRECT_FRAME_HEADER_BYTES);
  if (binary) frame.set(binary, DIRECT_FRAME_HEADER_BYTES + json.byteLength);
  return frame;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeDirectRequest(
  requestId: number,
  command: string,
  args: Record<string, unknown> | undefined,
  generation: number,
  binary?: Uint8Array,
): Uint8Array {
  const line = args === undefined ? { command } : { command, args };
  return encodeDirectFrame(
    DirectFrameKind.Request,
    requestId,
    generation,
    encoder.encode(JSON.stringify(line)),
    binary,
  );
}

export function encodeDirectResponse(
  requestId: number,
  generation: number,
  value: unknown,
  binary?: Uint8Array,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Response,
    requestId,
    generation,
    encoder.encode(JSON.stringify(value ?? null)),
    binary,
  );
}

export function encodeDirectError(
  requestId: number,
  generation: number,
  code: string,
  message: string,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Error,
    requestId,
    generation,
    encoder.encode(JSON.stringify({ code, message })),
  );
}

export function decodeDirectFrame(
  input: ArrayBuffer | ArrayBufferView,
): DirectFrame {
  const salvaged = salvageFrameHeader(input);
  const fail = (message: string): never => {
    throw new DirectFrameError(message, salvaged.requestId, salvaged.generation);
  };
  const bytes = toBytes(input);
  if (bytes.byteLength < DIRECT_FRAME_HEADER_BYTES) {
    fail(`direct frame too short: ${bytes.byteLength} bytes`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== DIRECT_FRAME_MAGIC) fail("bad direct frame magic");
  if (view.getUint8(4) !== DIRECT_FRAME_VERSION) fail("unsupported direct frame version");
  const jsonLen = view.getUint32(12, true);
  const jsonEnd = DIRECT_FRAME_HEADER_BYTES + jsonLen;
  if (jsonEnd > bytes.byteLength) fail("direct frame payload exceeds buffer");
  let json: unknown;
  try {
    json = JSON.parse(
      decoder.decode(bytes.subarray(DIRECT_FRAME_HEADER_BYTES, jsonEnd)),
    );
  } catch {
    fail("direct frame JSON undecodable");
  }
  return {
    kind: view.getUint8(5) as DirectFrameKindValue,
    flags: view.getUint8(6),
    requestId: view.getUint32(8, true),
    generation: view.getUint32(16, true),
    json,
    binary: bytes.subarray(jsonEnd),
  };
}

/** The addon surface one direct request is answered from (core process). */
export interface DirectCoreSurface {
  /** Coded envelope `{ ok, value }` / `{ ok: false, error }` as a value. */
  invokeCoded(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown>;
  /** Raw-bytes command result (bulk reads). */
  invokeBinary(
    command: string,
    args: Record<string, unknown>,
  ): Promise<ArrayBuffer | ArrayBufferView>;
  /** Coded envelope for a byte-input command (attachments). */
  invokeBytesCoded(
    command: string,
    args: Record<string, unknown>,
    bytes: Uint8Array,
  ): Promise<unknown>;
  cachedBinary?(command: string): ArrayBuffer | ArrayBufferView | null | undefined;
}

export interface AnswerDirectOptions {
  /** Commands answered as raw bytes instead of a JSON envelope. */
  readonly binaryCommands?: ReadonlySet<string>;
}

function envelopeError(envelope: unknown): { code: string; message: string } | null {
  if (typeof envelope !== "object" || envelope === null) return null;
  if ((envelope as { ok?: unknown }).ok !== false) return null;
  const error = (envelope as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) {
    return { code: "internal", message: "command failed" };
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  return {
    code: typeof code === "string" && code ? code : "internal",
    message: typeof message === "string" ? message : "command failed",
  };
}

function envelopeValue(envelope: unknown): unknown {
  if (
    typeof envelope === "object" &&
    envelope !== null &&
    (envelope as { ok?: unknown }).ok === true
  ) {
    return (envelope as { value?: unknown }).value;
  }
  return envelope;
}

/**
 * Turn one request frame into its response frame, the way the core does.
 *
 * An undecodable frame still gets a coded error reply (id/generation
 * salvaged from the header when possible, else 0), instead of a silent drop.
 */
export async function answerDirectRequest(
  input: ArrayBuffer | ArrayBufferView,
  core: DirectCoreSurface,
  options: AnswerDirectOptions = {},
): Promise<Uint8Array> {
  let frame: DirectFrame;
  try {
    frame = decodeDirectFrame(input);
  } catch (error) {
    const salvaged =
      error instanceof DirectFrameError
        ? { requestId: error.requestId, generation: error.generation }
        : salvageFrameHeader(input);
    return encodeDirectError(
      salvaged.requestId,
      salvaged.generation,
      "invalid_frame",
      error instanceof Error ? error.message : String(error),
    );
  }
  const errorReply = (code: string, message: string): Uint8Array =>
    encodeDirectError(frame.requestId, frame.generation, code, message);
  if (frame.kind !== DirectFrameKind.Request) {
    return errorReply("invalid_frame", `not a request frame: kind ${frame.kind}`);
  }
  const line = frame.json as { command?: unknown; args?: unknown } | null;
  if (typeof line !== "object" || line === null || typeof line.command !== "string") {
    return errorReply("invalid_frame", "malformed direct request: missing command");
  }
  const command = line.command;
  const args = (line.args ?? {}) as Record<string, unknown>;
  try {
    if (frame.flags & DIRECT_FRAME_HAS_BINARY) {
      const envelope = await core.invokeBytesCoded(command, args, frame.binary);
      const error = envelopeError(envelope);
      return error
        ? errorReply(error.code, error.message)
        : encodeDirectResponse(frame.requestId, frame.generation, envelopeValue(envelope));
    }
    if (options.binaryCommands?.has(command)) {
      const bulkSurface: CoreBulkSurface = {
        cachedBinary: (name) => core.cachedBinary?.(name) ?? null,
        invokeBinary: (name, bulkArgs) => core.invokeBinary(name, bulkArgs),
      };
      const { bytes } = await resolveCoreBinary(command, args, bulkSurface);
      return encodeDirectResponse(frame.requestId, frame.generation, null, bytes);
    }
    const envelope = await core.invokeCoded(command, args);
    const error = envelopeError(envelope);
    return error
      ? errorReply(error.code, error.message)
      : encodeDirectResponse(frame.requestId, frame.generation, envelopeValue(envelope));
  } catch (error) {
    return errorReply(
      "internal",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** One answered core-port frame, with legacy cache metadata when present. */
export interface AnsweredCorePortFrame {
  readonly frame: Uint8Array;
  readonly command?: string;
  readonly cacheHit?: boolean;
}

/**
 * Core-port dispatch shared by the legacy v3 and direct v4 surfaces.
 *
 * A v4 frame goes to `answerDirectRequest`. A decodable v3 frame keeps the
 * legacy path. Input matching neither surface gets the coded direct error
 * reply from `answerDirectRequest`, so garbage on this port gets a reply
 * rather than a silent drop. A decodable v3 frame with a non-request kind
 * yields `null` (no reply), matching the legacy handler.
 */
export async function answerCorePortFrame(
  input: unknown,
  direct: DirectCoreSurface,
  legacy: CoreBulkSurface,
  options: AnswerDirectOptions = {},
): Promise<AnsweredCorePortFrame | null> {
  const bytes = input as ArrayBuffer | ArrayBufferView;
  if (isDirectFrame(input)) {
    return { frame: await answerDirectRequest(bytes, direct, options) };
  }
  let frame;
  try {
    frame = decodeFrame(bytes);
  } catch {
    return { frame: await answerDirectRequest(bytes, direct, options) };
  }
  if (frame.kind !== FrameKind.Request) return null;
  try {
    const answer = await answerRequest(frame, legacy);
    return {
      frame: answer.frame,
      command: answer.command,
      cacheHit: answer.cacheHit,
    };
  } catch (error) {
    return {
      frame: encodeError(frame.requestId, String(error), frame.generation),
    };
  }
}
