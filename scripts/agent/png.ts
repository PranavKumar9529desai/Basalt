/**
 * Minimal PNG codec and pixel-lock helpers for agent visual artifacts.
 *
 * Chromium screenshots are 8-bit RGB/RGBA PNGs. Keeping the codec here (over
 * node:zlib) keeps the agent layer self-contained: no native image dependency,
 * no temp files for hashing or contact sheets.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";

export interface DecodedPng {
  width: number;
  height: number;
  /** Row-major RGBA pixels, 4 bytes per pixel. */
  rgba: Uint8Array;
}

export interface PngDimensions {
  width: number;
  height: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  const crcInput = Buffer.concat([typeBytes, Buffer.from(data)]);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([length, typeBytes, Buffer.from(data), crc]);
}

/** Read width/height from a PNG header without decoding pixels. */
export function pngDimensions(png: Buffer | Uint8Array): PngDimensions {
  const buffer = Buffer.isBuffer(png) ? png : Buffer.from(png);
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("invalid PNG: missing signature");
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

/** Decode an 8-bit non-interlaced PNG to RGBA. */
export function decodePng(png: Buffer | Uint8Array): DecodedPng {
  const buffer = Buffer.isBuffer(png) ? png : Buffer.from(png);
  const dims = pngDimensions(buffer);
  let offset = 8;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Buffer[] = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) throw new Error("invalid PNG: truncated chunk");
    const data = buffer.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      if (length < 13) throw new Error("invalid PNG: short IHDR");
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }
  if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${bitDepth}`);
  if (interlace !== 0) throw new Error("unsupported interlaced PNG");
  const channels =
    colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
  if (channels === 0) throw new Error(`unsupported PNG color type ${colorType}`);

  const inflated = inflateSync(Buffer.concat(idat));
  const rowBytes = dims.width * channels;
  const expected = (rowBytes + 1) * dims.height;
  if (inflated.length < expected) {
    throw new Error(`invalid PNG: expected ${expected} bytes, got ${inflated.length}`);
  }
  const raw = new Uint8Array(dims.height * rowBytes);
  const bpp = channels;
  for (let y = 0; y < dims.height; y += 1) {
    const sourceRow = y * (rowBytes + 1);
    const filter = inflated[sourceRow]!;
    const targetRow = y * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const value = inflated[sourceRow + 1 + x]!;
      const left = x >= bpp ? raw[targetRow + x - bpp]! : 0;
      const up = y > 0 ? raw[targetRow - rowBytes + x]! : 0;
      const upLeft = y > 0 && x >= bpp ? raw[targetRow - rowBytes + x - bpp]! : 0;
      let decoded: number;
      switch (filter) {
        case 0:
          decoded = value;
          break;
        case 1:
          decoded = value + left;
          break;
        case 2:
          decoded = value + up;
          break;
        case 3:
          decoded = value + ((left + up) >> 1);
          break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          decoded = value + predictor;
          break;
        }
        default:
          throw new Error(`invalid PNG filter ${filter}`);
      }
      raw[targetRow + x] = decoded & 0xff;
    }
  }

  const rgba = new Uint8Array(dims.width * dims.height * 4);
  for (let y = 0; y < dims.height; y += 1) {
    for (let x = 0; x < dims.width; x += 1) {
      const target = (y * dims.width + x) * 4;
      if (channels === 1) {
        const g = raw[y * rowBytes + x]!;
        rgba[target] = g;
        rgba[target + 1] = g;
        rgba[target + 2] = g;
        rgba[target + 3] = 255;
      } else if (channels === 2) {
        const g = raw[y * rowBytes + x * 2]!;
        rgba[target] = g;
        rgba[target + 1] = g;
        rgba[target + 2] = g;
        rgba[target + 3] = raw[y * rowBytes + x * 2 + 1]!;
      } else if (channels === 3) {
        rgba[target] = raw[y * rowBytes + x * 3]!;
        rgba[target + 1] = raw[y * rowBytes + x * 3 + 1]!;
        rgba[target + 2] = raw[y * rowBytes + x * 3 + 2]!;
        rgba[target + 3] = 255;
      } else {
        rgba[target] = raw[y * rowBytes + x * 4]!;
        rgba[target + 1] = raw[y * rowBytes + x * 4 + 1]!;
        rgba[target + 2] = raw[y * rowBytes + x * 4 + 2]!;
        rgba[target + 3] = raw[y * rowBytes + x * 4 + 3]!;
      }
    }
  }
  return { width: dims.width, height: dims.height, rgba };
}

/** Encode RGBA pixels as an 8-bit RGBA PNG. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  if (width <= 0 || height <= 0) throw new Error("encodePng: dimensions must be positive");
  if (rgba.length < width * height * 4) throw new Error("encodePng: pixel buffer too short");
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const rowBytes = width * 4;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (rowBytes + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * rowBytes, rowBytes).copy(
      raw,
      y * (rowBytes + 1) + 1,
    );
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

export interface StripHashOptions {
  /** Number of bands to hash. Defaults to 16. */
  strips?: number;
  /** Slice horizontally into rows (default) or vertically into columns. */
  orientation?: "rows" | "columns";
}

export interface StripHashResult {
  width: number;
  height: number;
  /** SHA-256 of the full decoded RGBA buffer (dimensions are compared separately). */
  sha256: string;
  /** One SHA-256 per strip, top-to-bottom or left-to-right. */
  strips: string[];
  stripCount: number;
}

export type PixelLock = StripHashResult;

export interface PixelLockComparison {
  ok: boolean;
  actual: StripHashResult;
  expected: { width: number; height: number; sha256: string; strips: string[] };
  mismatchStrips: number[];
  reason?: string;
}

function hashBytes(data: Uint8Array | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Hash a PNG's decoded pixels and horizontal/vertical strips. */
export function stripHash(
  input: string | Buffer | Uint8Array,
  options: StripHashOptions = {},
): StripHashResult {
  const png =
    typeof input === "string"
      ? readFileSync(input)
      : Buffer.isBuffer(input)
        ? input
        : Buffer.from(input);
  const decoded = decodePng(png);
  const { width, height, rgba } = decoded;
  const requested = Math.max(1, Math.floor(options.strips ?? 16));
  const orientation = options.orientation ?? "rows";
  const limit = orientation === "rows" ? height : width;
  const stripCount = Math.min(requested, limit);
  const strips: string[] = [];
  for (let index = 0; index < stripCount; index += 1) {
    const start = Math.floor((index * limit) / stripCount);
    const end = Math.floor(((index + 1) * limit) / stripCount);
    if (orientation === "rows") {
      const slice = rgba.subarray(start * width * 4, end * width * 4);
      strips.push(hashBytes(slice));
    } else {
      const widthPixels = Math.max(1, end - start);
      const column = new Uint8Array(widthPixels * height * 4);
      for (let y = 0; y < height; y += 1) {
        const sourceStart = (y * width + start) * 4;
        column.set(
          rgba.subarray(sourceStart, sourceStart + widthPixels * 4),
          y * widthPixels * 4,
        );
      }
      strips.push(hashBytes(column));
    }
  }
  return {
    width,
    height,
    sha256: hashBytes(rgba),
    strips,
    stripCount,
  };
}

/** Build a pixel lock (dimensions, full hash and strip hashes) for an image. */
export function createPixelLock(
  input: string | Buffer | Uint8Array,
  options: StripHashOptions = {},
): PixelLock {
  return stripHash(input, options);
}

function parseExpected(expected: PixelLock | string | Buffer): PixelLock {
  if (Buffer.isBuffer(expected)) return JSON.parse(expected.toString("utf8")) as PixelLock;
  if (typeof expected === "string") {
    const trimmed = expected.trim();
    if (/^[0-9a-f]{64}$/i.test(trimmed)) {
      return { width: 0, height: 0, sha256: trimmed.toLowerCase(), strips: [], stripCount: 0 };
    }
    if (existsSync(trimmed)) {
      return JSON.parse(readFileSync(trimmed, "utf8")) as PixelLock;
    }
    return JSON.parse(trimmed) as PixelLock;
  }
  return expected;
}

/**
 * Compare an image with a saved pixel lock. Hash-only locks compare the full
 * pixel hash; locks created by `createPixelLock` also report which strips moved.
 */
export function pixelLock(
  input: string | Buffer | Uint8Array,
  expected: PixelLock | string | Buffer,
  options: StripHashOptions = {},
): PixelLockComparison {
  const actual = stripHash(input, options);
  const parsed = parseExpected(expected);
  const mismatchStrips: number[] = [];
  const expectedHasStrips = parsed.strips.length > 0;
  if (expectedHasStrips) {
    const count = Math.max(parsed.strips.length, actual.strips.length);
    for (let index = 0; index < count; index += 1) {
      if (parsed.strips[index] !== actual.strips[index]) mismatchStrips.push(index);
    }
  }
  const dimensionMismatch =
    parsed.width > 0 &&
    parsed.height > 0 &&
    (parsed.width !== actual.width || parsed.height !== actual.height);
  const hashMismatch = parsed.sha256.toLowerCase() !== actual.sha256;
  const ok = !dimensionMismatch && !hashMismatch && mismatchStrips.length === 0;
  let reason: string | undefined;
  if (!ok) {
    const parts: string[] = [];
    if (dimensionMismatch) parts.push(`dimensions ${actual.width}x${actual.height} != ${parsed.width}x${parsed.height}`);
    if (hashMismatch) parts.push(`sha256 ${actual.sha256} != ${parsed.sha256}`);
    if (mismatchStrips.length > 0) parts.push(`strips changed: ${mismatchStrips.join(", ")}`);
    reason = parts.join("; ");
  }
  return { ok, actual, expected: parsed, mismatchStrips, reason };
}

/** Throw a diagnostic error when an image no longer matches its pixel lock. */
export function assertPixelLock(
  input: string | Buffer | Uint8Array,
  expected: PixelLock | string | Buffer,
  options: StripHashOptions & { label?: string } = {},
): StripHashResult {
  const result = pixelLock(input, expected, options);
  if (!result.ok) {
    const label = options.label ?? "pixel lock";
    throw new Error(`${label} mismatch: ${result.reason ?? "pixels changed"}`);
  }
  return result.actual;
}

export interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** Nearest-neighbour scale to a target width (preserves aspect ratio). */
export function scaleImageToWidth(image: RgbaImage, targetWidth: number): RgbaImage {
  const width = Math.max(1, Math.round(targetWidth));
  const height = Math.max(1, Math.round((image.height * width) / image.width));
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(image.height - 1, Math.floor((y * image.height) / height));
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(image.width - 1, Math.floor((x * image.width) / width));
      const source = (sourceY * image.width + sourceX) * 4;
      const target = (y * width + x) * 4;
      rgba[target] = image.rgba[source]!;
      rgba[target + 1] = image.rgba[source + 1]!;
      rgba[target + 2] = image.rgba[source + 2]!;
      rgba[target + 3] = image.rgba[source + 3]!;
    }
  }
  return { width, height, rgba };
}

/** Composite images into a simple grid contact sheet. */
export function buildContactSheet(
  images: RgbaImage[],
  options: { columns?: number; cellWidth?: number; gap?: number; background?: readonly [number, number, number] } = {},
): RgbaImage {
  if (images.length === 0) throw new Error("buildContactSheet: no images");
  const columns = Math.max(1, options.columns ?? Math.min(3, images.length));
  const cellWidth = Math.max(1, options.cellWidth ?? 480);
  const gap = Math.max(0, options.gap ?? 12);
  const background = options.background ?? [17, 17, 17];
  const scaled = images.map((image) => scaleImageToWidth(image, cellWidth));
  const rows = Math.ceil(scaled.length / columns);
  const rowHeights = Array.from({ length: rows }, (_, row) => {
    let max = 0;
    for (let col = 0; col < columns; col += 1) {
      const image = scaled[row * columns + col];
      if (image) max = Math.max(max, image.height);
    }
    return max;
  });
  const width = columns * cellWidth + (columns + 1) * gap;
  const height =
    rowHeights.reduce((sum, value) => sum + value, 0) + (rows + 1) * gap;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = background[0];
    rgba[i * 4 + 1] = background[1];
    rgba[i * 4 + 2] = background[2];
    rgba[i * 4 + 3] = 255;
  }
  let yOffset = gap;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const image = scaled[row * columns + col];
      if (!image) continue;
      const xOffset = gap + col * (cellWidth + gap);
      for (let y = 0; y < image.height; y += 1) {
        for (let x = 0; x < image.width; x += 1) {
          const source = (y * image.width + x) * 4;
          const target = ((yOffset + y) * width + xOffset + x) * 4;
          const alpha = image.rgba[source + 3]! / 255;
          for (let channel = 0; channel < 3; channel += 1) {
            rgba[target + channel] = Math.round(
              image.rgba[source + channel]! * alpha +
                background[channel]! * (1 - alpha),
            );
          }
          rgba[target + 3] = 255;
        }
      }
    }
    yOffset += rowHeights[row]! + gap;
  }
  return { width, height, rgba };
}
