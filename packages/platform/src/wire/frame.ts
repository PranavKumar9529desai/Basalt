/**
 * Binary frames for the renderer ↔ core port.
 *
 * Little-endian, fixed 16-byte header. Phase 1 carries a UTF-8 command name in
 * the request payload and raw snapshot bytes in the response; the header is
 * shaped so method ids and MessagePack payloads can replace the body without a
 * second transport.
 *
 * No DOM or Electron imports: the Electron main process imports this module
 * too, so it must stay runtime-agnostic.
 */

export const FRAME_MAGIC = 0x54534142; // "BAST" in little-endian byte order
export const FRAME_VERSION = 1;
export const FRAME_HEADER_BYTES = 16;

export const FrameKind = {
  Request: 1,
  Response: 2,
  Error: 3,
} as const;

export type FrameKindValue = (typeof FrameKind)[keyof typeof FrameKind];

export interface Frame {
  kind: FrameKindValue;
  requestId: number;
  payload: Uint8Array;
}

export function encodeFrame(
  kind: FrameKindValue,
  requestId: number,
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
  frame.set(payload, FRAME_HEADER_BYTES);
  return frame;
}

export function encodeCommandRequest(requestId: number, command: string): Uint8Array {
  return encodeFrame(FrameKind.Request, requestId, new TextEncoder().encode(command));
}

export function encodeError(requestId: number, message: string): Uint8Array {
  return encodeFrame(FrameKind.Error, requestId, new TextEncoder().encode(message));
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
    payload: bytes.subarray(FRAME_HEADER_BYTES, FRAME_HEADER_BYTES + payloadLen),
  };
}

export function decodeCommandRequest(payload: Uint8Array): string {
  return new TextDecoder().decode(payload);
}
