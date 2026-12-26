/**
 * Binary frames v5 for the direct renderer ↔ core transport (ADR-0153) —
 * the only wire format on the core port (no v4 runtime parsing path).
 *
 * 32-byte little-endian header:
 * - `0..4`:   magic (`0x54534142`, `"BAST"`)
 * - `4`:      version (`5`)
 * - `5`:      kind (`1=Request`, `2=Response`, `3=Error`, `4=Event`)
 * - `6`:      flags (`bit 0 = HAS_BINARY`, `bit 1 = HAS_JSON`)
 * - `7`:      reserved (`0`)
 * - `8..12`:  `requestId` (u32 LE; `0` for events)
 * - `12..16`: `coreInstanceId` (u32 LE)
 * - `16..20`: `vaultEpoch` (u32 LE)
 * - `20..24`: `jsonLen` (u32 LE)
 * - `24..28`: `binaryLen` (u32 LE)
 * - `28..32`: reserved2 (`0`)
 *
 * Payload follows immediately: `jsonLen` UTF-8 JSON bytes, then
 * `binaryLen` raw binary bytes.
 *
 * No DOM or Electron imports. Rust owns production framing/dispatch;
 * `answerDirectRequest` remains as the JS reference parity oracle and test
 * helper.
 */

export const DIRECT_FRAME_MAGIC = 0x54534142; // "BAST"
export const DIRECT_FRAME_VERSION = 5;
export const DIRECT_FRAME_HEADER_BYTES = 32;

export const DirectFrameKind = {
  Request: 1,
  Response: 2,
  Error: 3,
  Event: 4,
} as const;

export type DirectFrameKindValue =
  (typeof DirectFrameKind)[keyof typeof DirectFrameKind];

/** Flag bit: a raw byte section follows the JSON section (may be 0 bytes). */
export const DIRECT_FRAME_HAS_BINARY = 1;
/** Flag bit: a non-empty JSON section follows the header. */
export const DIRECT_FRAME_HAS_JSON = 2;
export const DIRECT_FRAME_KNOWN_FLAGS =
  DIRECT_FRAME_HAS_BINARY | DIRECT_FRAME_HAS_JSON;

export const DIRECT_FRAME_MAX_JSON_BYTES = 16 * 1024 * 1024;
export const DIRECT_FRAME_MAX_BINARY_BYTES = 64 * 1024 * 1024;

export interface FrameLimits {
  readonly maxJsonBytes: number;
  readonly maxBinaryBytes: number;
}

export const DEFAULT_FRAME_LIMITS: FrameLimits = Object.freeze({
  maxJsonBytes: DIRECT_FRAME_MAX_JSON_BYTES,
  maxBinaryBytes: DIRECT_FRAME_MAX_BINARY_BYTES,
});

export interface FrameIdentity {
  readonly requestId: number;
  readonly coreInstanceId: number;
  readonly vaultEpoch: number;
}

export interface DirectFrame {
  readonly kind: DirectFrameKindValue;
  readonly flags: number;
  readonly requestId: number;
  readonly coreInstanceId: number;
  readonly vaultEpoch: number;
  /** Decoded JSON section; `null` when `DIRECT_FRAME_HAS_JSON` is unset. */
  readonly json: unknown;
  /** Raw byte section; empty unless `DIRECT_FRAME_HAS_BINARY` is set. */
  readonly binary: Uint8Array;
}

export class DirectFrameError extends Error {
  constructor(
    message: string,
    readonly requestId: number,
    readonly coreInstanceId: number,
    readonly vaultEpoch: number,
  ) {
    super(message);
    this.name = "DirectFrameError";
  }
}

const ZERO_IDENTITY: FrameIdentity = Object.freeze({
  requestId: 0,
  coreInstanceId: 0,
  vaultEpoch: 0,
});

function toBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  return input instanceof ArrayBuffer
    ? new Uint8Array(input)
    : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

/** True when the input opens with the v5 magic+version (safe on any input). */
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

/** Best-effort identity salvage for error replies to undecodable frames. */
export function salvageFrameHeader(input: unknown): FrameIdentity {
  if (!(input instanceof ArrayBuffer) && !ArrayBuffer.isView(input)) {
    return ZERO_IDENTITY;
  }
  const bytes = toBytes(input as ArrayBuffer | ArrayBufferView);
  if (bytes.byteLength < DIRECT_FRAME_HEADER_BYTES) return ZERO_IDENTITY;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== DIRECT_FRAME_MAGIC) return ZERO_IDENTITY;
  return {
    requestId: view.getUint32(8, true),
    coreInstanceId: view.getUint32(12, true),
    vaultEpoch: view.getUint32(16, true),
  };
}

function isValidKind(kind: number): kind is DirectFrameKindValue {
  return (
    kind === DirectFrameKind.Request ||
    kind === DirectFrameKind.Response ||
    kind === DirectFrameKind.Error ||
    kind === DirectFrameKind.Event
  );
}

export function encodeDirectFrame(
  kind: DirectFrameKindValue,
  requestId: number,
  coreInstanceId: number,
  vaultEpoch: number,
  json?: Uint8Array,
  binary?: Uint8Array,
): Uint8Array {
  const jsonBytes = json && json.byteLength > 0 ? json : undefined;
  const binaryLen = binary?.byteLength ?? 0;
  let flags = 0;
  if (jsonBytes) flags |= DIRECT_FRAME_HAS_JSON;
  if (binary !== undefined) flags |= DIRECT_FRAME_HAS_BINARY;
  const jsonLen = jsonBytes?.byteLength ?? 0;
  const frame = new Uint8Array(DIRECT_FRAME_HEADER_BYTES + jsonLen + binaryLen);
  const view = new DataView(frame.buffer);
  view.setUint32(0, DIRECT_FRAME_MAGIC, true);
  view.setUint8(4, DIRECT_FRAME_VERSION);
  view.setUint8(5, kind);
  view.setUint8(6, flags);
  view.setUint8(7, 0);
  view.setUint32(8, requestId >>> 0, true);
  view.setUint32(12, coreInstanceId >>> 0, true);
  view.setUint32(16, vaultEpoch >>> 0, true);
  view.setUint32(20, jsonLen >>> 0, true);
  view.setUint32(24, binaryLen >>> 0, true);
  view.setUint32(28, 0, true);
  if (jsonBytes) frame.set(jsonBytes, DIRECT_FRAME_HEADER_BYTES);
  if (binary && binaryLen > 0) {
    frame.set(binary, DIRECT_FRAME_HEADER_BYTES + jsonLen);
  }
  return frame;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function encodeDirectRequest(
  requestId: number,
  command: string,
  args: Record<string, unknown> | undefined,
  coreInstanceId: number,
  vaultEpoch: number,
  binary?: Uint8Array,
): Uint8Array {
  const line = args === undefined ? { command } : { command, args };
  return encodeDirectFrame(
    DirectFrameKind.Request,
    requestId,
    coreInstanceId,
    vaultEpoch,
    encoder.encode(JSON.stringify(line)),
    binary,
  );
}

export function encodeDirectResponse(
  requestId: number,
  coreInstanceId: number,
  vaultEpoch: number,
  value: unknown,
  binary?: Uint8Array,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Response,
    requestId,
    coreInstanceId,
    vaultEpoch,
    encoder.encode(JSON.stringify(value ?? null)),
    binary,
  );
}

/** Encode a bulk binary response with zero JSON bytes (no `"null"` prefix). */
export function encodeDirectBinaryResponse(
  requestId: number,
  coreInstanceId: number,
  vaultEpoch: number,
  binary: Uint8Array,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Response,
    requestId,
    coreInstanceId,
    vaultEpoch,
    undefined,
    binary,
  );
}

/** Encode a binary-body response: small metadata JSON plus raw body bytes. */
export function encodeDirectBinaryBodyResponse(
  requestId: number,
  coreInstanceId: number,
  vaultEpoch: number,
  metadata: unknown,
  binary: Uint8Array,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Response,
    requestId,
    coreInstanceId,
    vaultEpoch,
    encoder.encode(JSON.stringify(metadata ?? null)),
    binary,
  );
}

export function encodeDirectError(
  requestId: number,
  coreInstanceId: number,
  vaultEpoch: number,
  code: string,
  message: string,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Error,
    requestId,
    coreInstanceId,
    vaultEpoch,
    encoder.encode(JSON.stringify({ code, message })),
  );
}

export function encodeDirectEvent(
  coreInstanceId: number,
  vaultEpoch: number,
  event: string,
  payload: unknown,
): Uint8Array {
  return encodeDirectFrame(
    DirectFrameKind.Event,
    0,
    coreInstanceId,
    vaultEpoch,
    encoder.encode(JSON.stringify({ event, payload })),
  );
}

export function decodeDirectFrame(
  input: ArrayBuffer | ArrayBufferView,
  limits: FrameLimits = DEFAULT_FRAME_LIMITS,
): DirectFrame {
  const salvaged = salvageFrameHeader(input);
  const fail = (message: string): never => {
    throw new DirectFrameError(
      message,
      salvaged.requestId,
      salvaged.coreInstanceId,
      salvaged.vaultEpoch,
    );
  };
  const bytes = toBytes(input);
  if (bytes.byteLength < DIRECT_FRAME_HEADER_BYTES) {
    fail(`direct frame too short: ${bytes.byteLength} bytes`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== DIRECT_FRAME_MAGIC) {
    fail("bad direct frame magic");
  }
  const version = view.getUint8(4);
  if (version !== DIRECT_FRAME_VERSION) {
    fail(`unsupported direct frame version: ${version}`);
  }
  const rawKind = view.getUint8(5);
  if (!isValidKind(rawKind)) {
    throw new DirectFrameError(
      `invalid direct frame kind: ${rawKind}`,
      salvaged.requestId,
      salvaged.coreInstanceId,
      salvaged.vaultEpoch,
    );
  }
  const kind: DirectFrameKindValue = rawKind;
  const flags = view.getUint8(6);
  if ((flags & ~DIRECT_FRAME_KNOWN_FLAGS) !== 0) {
    fail(`unknown direct frame flags: ${flags}`);
  }
  if (view.getUint8(7) !== 0 || view.getUint32(28, true) !== 0) {
    fail("non-zero reserved header bytes");
  }
  const jsonLen = view.getUint32(20, true);
  const binaryLen = view.getUint32(24, true);
  if (jsonLen > limits.maxJsonBytes) {
    fail(`JSON payload exceeds limit: ${jsonLen} > ${limits.maxJsonBytes}`);
  }
  if (binaryLen > limits.maxBinaryBytes) {
    fail(
      `binary payload exceeds limit: ${binaryLen} > ${limits.maxBinaryBytes}`,
    );
  }
  const hasJson = (flags & DIRECT_FRAME_HAS_JSON) !== 0;
  const hasBinary = (flags & DIRECT_FRAME_HAS_BINARY) !== 0;
  if (jsonLen > 0 && !hasJson) {
    fail("JSON length set without HAS_JSON flag");
  }
  if (jsonLen === 0 && hasJson) {
    fail("HAS_JSON flag set with empty JSON length");
  }
  if (binaryLen > 0 && !hasBinary) {
    fail("binary length set without HAS_BINARY flag");
  }
  const jsonEnd = DIRECT_FRAME_HEADER_BYTES + jsonLen;
  const total = jsonEnd + binaryLen;
  if (total !== bytes.byteLength) {
    fail(
      `direct frame length mismatch: expected ${total} bytes, got ${bytes.byteLength}`,
    );
  }
  let json: unknown = null;
  if (jsonLen > 0) {
    let text: string;
    try {
      text = decoder.decode(bytes.subarray(DIRECT_FRAME_HEADER_BYTES, jsonEnd));
    } catch {
      fail("direct frame JSON invalid UTF-8");
    }
    try {
      json = JSON.parse(text!);
    } catch {
      fail("direct frame JSON undecodable");
    }
  }
  return {
    kind,
    flags,
    requestId: view.getUint32(8, true),
    coreInstanceId: view.getUint32(12, true),
    vaultEpoch: view.getUint32(16, true),
    json,
    binary: bytes.subarray(jsonEnd, total),
  };
}

/** The addon surface the JS reference dispatcher answers from (tests only). */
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
  /** Binary-body command returning `{ metadata, body }`. */
  invokeBinaryBody?(
    command: string,
    args: Record<string, unknown>,
  ): Promise<
    | { ok: true; value: { metadata: unknown; body: ArrayBuffer | ArrayBufferView } }
    | { ok: false; error: { code: string; message: string } }
  >;
  cachedBinary?(
    command: string,
  ): ArrayBuffer | ArrayBufferView | null | undefined;
}

const HANDSHAKE_COMMANDS: readonly string[] = Object.freeze([
  "boot",
  "set_vault",
  "open_vault",
  "create_new_vault",
  "clear_vault",
]);

export interface AnswerDirectOptions {
  /** Bulk commands answered as raw bytes with zero JSON bytes. */
  readonly binaryCommands?: ReadonlySet<string>;
  /** Binary-body commands answered as metadata JSON plus raw body bytes. */
  readonly binaryBodyCommands?: ReadonlySet<string>;
  /** Known byte-input commands; when provided, rejects unlisted byte calls. */
  readonly byteCommands?: ReadonlySet<string>;
  /** Optional payload limits override (tests). */
  readonly limits?: FrameLimits;
  /** Optional identity override stamped on responses (tests). */
  readonly identity?: {
    readonly coreInstanceId: number;
    readonly vaultEpoch: number;
  };
}

function envelopeError(
  envelope: unknown,
): { code: string; message: string } | null {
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
 * JS reference parity oracle for Rust `route_framed`. Production Core
 * forwards raw buffers straight to Rust; this dispatcher is test-only.
 */
export async function answerDirectRequest(
  input: ArrayBuffer | ArrayBufferView,
  core: DirectCoreSurface,
  options: AnswerDirectOptions = {},
): Promise<Uint8Array> {
  let frame: DirectFrame;
  try {
    frame = decodeDirectFrame(input, options.limits);
  } catch (error) {
    const salvaged =
      error instanceof DirectFrameError
        ? {
            requestId: error.requestId,
            coreInstanceId: error.coreInstanceId,
            vaultEpoch: error.vaultEpoch,
          }
        : salvageFrameHeader(input);
    return encodeDirectError(
      salvaged.requestId,
      salvaged.coreInstanceId,
      salvaged.vaultEpoch,
      "invalid_frame",
      error instanceof Error ? error.message : String(error),
    );
  }
  const coreInstanceId =
    options.identity?.coreInstanceId ?? frame.coreInstanceId;
  const vaultEpoch = options.identity?.vaultEpoch ?? frame.vaultEpoch;
  const errorReply = (code: string, message: string): Uint8Array =>
    encodeDirectError(frame.requestId, coreInstanceId, vaultEpoch, code, message);
  if (frame.kind !== DirectFrameKind.Request) {
    return errorReply(
      "invalid_frame",
      `not a request frame: kind ${frame.kind}`,
    );
  }
  const line = frame.json as { command?: unknown; args?: unknown } | null;
  if (
    typeof line !== "object" ||
    line === null ||
    typeof line.command !== "string"
  ) {
    return errorReply(
      "invalid_frame",
      "malformed direct request: missing command",
    );
  }
  if (
    line.args !== undefined &&
    line.args !== null &&
    (typeof line.args !== "object" || Array.isArray(line.args))
  ) {
    return errorReply(
      "invalid_frame",
      "malformed direct request: args must be an object",
    );
  }
  const command = line.command;
  const args = (line.args ?? {}) as Record<string, unknown>;
  const requestZero =
    frame.coreInstanceId === 0 && frame.vaultEpoch === 0;
  const currentMatches =
    frame.coreInstanceId === coreInstanceId &&
    frame.vaultEpoch === vaultEpoch;
  if (
    !HANDSHAKE_COMMANDS.includes(command) &&
    !requestZero &&
    !currentMatches
  ) {
    return errorReply(
      "stale_generation",
      `stale generation: expected (${coreInstanceId}, ${vaultEpoch}), received (${frame.coreInstanceId}, ${frame.vaultEpoch})`,
    );
  }
  try {
    if (frame.flags & DIRECT_FRAME_HAS_BINARY) {
      if (options.byteCommands && !options.byteCommands.has(command)) {
        return errorReply("unknown_command", `Unknown command: ${command}`);
      }
      const envelope = await core.invokeBytesCoded(command, args, frame.binary);
      const error = envelopeError(envelope);
      return error
        ? errorReply(error.code, error.message)
        : encodeDirectResponse(
            frame.requestId,
            coreInstanceId,
            vaultEpoch,
            envelopeValue(envelope),
          );
    }
    if (options.binaryBodyCommands?.has(command)) {
      if (!core.invokeBinaryBody) {
        return errorReply("unknown_command", `Unknown command: ${command}`);
      }
      const outcome = await core.invokeBinaryBody(command, args);
      if (!outcome.ok) {
        return errorReply(outcome.error.code, outcome.error.message);
      }
      return encodeDirectBinaryBodyResponse(
        frame.requestId,
        coreInstanceId,
        vaultEpoch,
        outcome.value.metadata,
        toBytes(outcome.value.body),
      );
    }
    if (options.binaryCommands?.has(command)) {
      const bytes = await resolveCoreBinary(core, command, args);
      return encodeDirectBinaryResponse(
        frame.requestId,
        coreInstanceId,
        vaultEpoch,
        bytes,
      );
    }
    const envelope = await core.invokeCoded(command, args);
    const error = envelopeError(envelope);
    return error
      ? errorReply(error.code, error.message)
      : encodeDirectResponse(
          frame.requestId,
          coreInstanceId,
          vaultEpoch,
          envelopeValue(envelope),
        );
  } catch (error) {
    return errorReply(
      "internal",
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function resolveCoreBinary(
  core: DirectCoreSurface,
  command: string,
  args: Record<string, unknown>,
): Promise<Uint8Array> {
  const parameterless = Object.keys(args).length === 0;
  const cached = parameterless ? core.cachedBinary?.(command) : null;
  const result =
    cached == null ? await core.invokeBinary(command, args) : cached;
  return toBytes(result);
}
