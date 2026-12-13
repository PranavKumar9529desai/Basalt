/**
 * Binary frames for the renderer ↔ core port.
 *
 * Little-endian, fixed 20-byte header. The generation stamp travels in the
 * header so a response can be refused before its payload is decoded; the
 * renderer compares it with the generation requested at dispatch time.
 *
 * A request payload is a JSON `{ command, args }` envelope, so a bulk call
 * carries its arguments across the port instead of relying on a settings
 * write that lands later. A response payload is the raw binary result; an
 * error payload is the UTF-8 message.
 *
 * Frames travel as plain structured clones. Electron's `MessagePortMain`
 * accepts only `MessagePortMain` objects in a transfer list (`DisentanglePorts`
 * in `message_port.cc`) and its deserializer does not read transferred or
 * shared `ArrayBuffer`s, so listing a buffer there throws and drops the
 * response instead of moving it. The binary payload copy is therefore a
 * platform floor, not something this module can remove.
 *
 * No DOM or Electron imports: the Electron main process imports this module
 * too, and the `core` utility process bundles it, so it stays runtime-agnostic.
 */

export const FRAME_MAGIC = 0x54534142; // "BAST" in little-endian byte order
export const FRAME_VERSION = 3;
export const FRAME_HEADER_BYTES = 20;

export const FrameKind = {
  Request: 1,
  Response: 2,
  Error: 3,
} as const;

export type FrameKindValue = (typeof FrameKind)[keyof typeof FrameKind];

export interface Frame {
  kind: FrameKindValue;
  requestId: number;
  generation: number;
  payload: Uint8Array;
}

/** One decoded request: the endpoint plus the arguments it was called with. */
export interface CommandRequest {
  readonly command: string;
  readonly args?: Record<string, unknown>;
}

export function encodeFrame(
  kind: FrameKindValue,
  requestId: number,
  generation: number,
  payload: Uint8Array,
): Uint8Array {
  const frame = new Uint8Array(FRAME_HEADER_BYTES + payload.byteLength);
  const view = new DataView(frame.buffer);
  view.setUint32(0, FRAME_MAGIC, true);
  view.setUint8(4, FRAME_VERSION);
  view.setUint8(5, kind);
  view.setUint16(6, 0, true);
  view.setUint32(8, requestId >>> 0, true);
  view.setUint32(12, payload.byteLength, true);
  view.setUint32(16, generation >>> 0, true);
  frame.set(payload, FRAME_HEADER_BYTES);
  return frame;
}

export function encodeCommandRequest(
  requestId: number,
  command: string,
  generation: number,
  args?: Record<string, unknown>,
): Uint8Array {
  const request: CommandRequest =
    args === undefined ? { command } : { command, args };
  return encodeFrame(
    FrameKind.Request,
    requestId,
    generation,
    new TextEncoder().encode(JSON.stringify(request)),
  );
}

export function encodeError(
  requestId: number,
  message: string,
  generation: number,
): Uint8Array {
  return encodeFrame(
    FrameKind.Error,
    requestId,
    generation,
    new TextEncoder().encode(message),
  );
}

export function decodeFrame(input: ArrayBuffer | ArrayBufferView): Frame {
  const bytes =
    input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (bytes.byteLength < FRAME_HEADER_BYTES) {
    throw new Error(`frame too short: ${bytes.byteLength} bytes`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== FRAME_MAGIC) {
    throw new Error(`bad frame magic 0x${magic.toString(16)}`);
  }
  const version = view.getUint8(4);
  if (version !== FRAME_VERSION) {
    throw new Error(`unsupported frame version ${version}`);
  }
  const payloadLen = view.getUint32(12, true);
  if (FRAME_HEADER_BYTES + payloadLen > bytes.byteLength) {
    throw new Error("frame payload exceeds buffer");
  }
  return {
    kind: view.getUint8(5) as FrameKindValue,
    requestId: view.getUint32(8, true),
    generation: view.getUint32(16, true),
    payload: bytes.subarray(FRAME_HEADER_BYTES, FRAME_HEADER_BYTES + payloadLen),
  };
}

export function decodeCommandRequest(payload: Uint8Array): CommandRequest {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(payload));
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("malformed command request");
  }
  const { command, args } = parsed as { command?: unknown; args?: unknown };
  if (typeof command !== "string") {
    throw new Error("malformed command request: missing command");
  }
  if (args === undefined) return { command };
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    throw new Error("malformed command request: args is not an object");
  }
  return { command, args: args as Record<string, unknown> };
}

/** The core process surface one request frame is answered from. */
export interface CoreBulkSurface {
  /** Generation-keyed bytes for the current settings, or null on a miss. */
  cachedBinary(
    command: string,
  ): ArrayBuffer | ArrayBufferView | null | undefined;
  invokeBinary(
    command: string,
    args: Record<string, unknown>,
  ): Promise<ArrayBuffer | ArrayBufferView>;
}

export interface ResolvedBinary {
  readonly bytes: Uint8Array;
  readonly cacheHit: boolean;
}

/**
 * Resolve one core call to bytes, applying the cache policy.
 *
 * The cached snapshot is keyed by the persisted settings, not by the request's
 * arguments, so only a parameterless request may be served from it — a
 * `get_vault_tree({ sortOrder })` has to invoke the handler or the caller
 * receives bytes in the wrong order.
 */
export async function resolveCoreBinary(
  command: string,
  args: Record<string, unknown>,
  core: CoreBulkSurface,
): Promise<ResolvedBinary> {
  const parameterless = Object.keys(args).length === 0;
  const cached = parameterless ? core.cachedBinary(command) : null;
  return {
    bytes: asBytes(
      cached == null ? await core.invokeBinary(command, args) : cached,
    ),
    cacheHit: cached != null,
  };
}

export interface AnsweredRequest {
  /** The response frame to post, stamped with the request's id and generation. */
  readonly frame: Uint8Array;
  readonly command: string;
  readonly cacheHit: boolean;
}

/** Turn one request frame into its response frame, the way the core does. */
export async function answerRequest(
  frame: Frame,
  core: CoreBulkSurface,
): Promise<AnsweredRequest> {
  if (frame.kind !== FrameKind.Request) {
    throw new Error(`not a request frame: kind ${frame.kind}`);
  }
  const { command, args } = decodeCommandRequest(frame.payload);
  const { bytes, cacheHit } = await resolveCoreBinary(command, args ?? {}, core);
  return {
    frame: encodeFrame(
      FrameKind.Response,
      frame.requestId,
      frame.generation,
      bytes,
    ),
    command,
    cacheHit,
  };
}

function asBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  return input instanceof ArrayBuffer
    ? new Uint8Array(input)
    : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}
