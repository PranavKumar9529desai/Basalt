/**
 * Pixel + SSIM diff for the graph parity harness.
 *
 * Decodes two PNGs with Node's zlib (no image dependency), reports the changed
 * pixel share, RGB absolute-error distribution, and a windowed SSIM over
 * luminance. Two independent captures of the same frozen fixture land at SSIM
 * 1 and 0 changed pixels; the first non-zero number is the interesting one.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

export interface PngImage {
  width: number;
  height: number;
  /** RGBA8, row-major. */
  rgba: Uint8Array;
}

export interface DiffMetrics {
  width: number;
  height: number;
  /** Pixels with any RGB channel delta above `tolerance`. */
  changedPixels: number;
  /** `changedPixels / (width * height) * 100`. */
  changedPct: number;
  /** Mean absolute RGB-channel error (0..255). */
  meanAbsError: number;
  /** 95th percentile absolute RGB-channel error (0..255). */
  p95AbsError: number;
  /** Largest absolute channel error (0..255). */
  maxAbsError: number;
  /** Pixels whose alpha delta is above `tolerance`. */
  alphaChangedPixels: number;
  /** Mean windowed SSIM over luminance (1 = identical). */
  ssim: number;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const SSIM_WINDOW = 8;
const SSIM_C1 = (0.01 * 255) ** 2;
const SSIM_C2 = (0.03 * 255) ** 2;

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function channelsFor(colorType: number): number {
  switch (colorType) {
    case 0:
      return 1;
    case 2:
      return 3;
    case 4:
      return 2;
    case 6:
      return 4;
    default:
      throw new Error(`unsupported PNG color type ${colorType}`);
  }
}

/** Decode an 8-bit, non-interlaced PNG into RGBA8. */
export function decodePng(bytes: Uint8Array): PngImage {
  if (
    bytes.length < 8 ||
    !PNG_SIGNATURE.every((value, i) => bytes[i] === value)
  ) {
    throw new Error("not a PNG");
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 0;
  const idat: Uint8Array[] = [];

  while (offset + 12 <= bytes.length) {
    const length = readU32(bytes, offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = readU32(data, 0);
      height = readU32(data, 4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }

  if (width <= 0 || height <= 0) throw new Error("PNG has no dimensions");
  if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${bitDepth}`);
  if (interlace !== 0) throw new Error("interlaced PNG is not supported");
  if (idat.length === 0) throw new Error("PNG has no image data");

  let compressedLength = 0;
  for (const chunk of idat) compressedLength += chunk.length;
  const compressed = new Uint8Array(compressedLength);
  let at = 0;
  for (const chunk of idat) {
    compressed.set(chunk, at);
    at += chunk.length;
  }

  const channels = channelsFor(colorType);
  const stride = width * channels;
  const expected = height * (stride + 1);
  const raw = inflateSync(compressed);
  if (raw.length < expected) {
    throw new Error(
      `PNG data is short: ${raw.length} < ${expected} bytes after inflation`,
    );
  }

  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const src = rowStart + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[src + x];
      const left = x >= channels ? pixels[dst + x - channels] : 0;
      const up = y > 0 ? pixels[dst - stride + x] : 0;
      const upLeft =
        y > 0 && x >= channels ? pixels[dst - stride + x - channels] : 0;
      let reconstructed: number;
      switch (filter) {
        case 0:
          reconstructed = value;
          break;
        case 1:
          reconstructed = (value + left) & 0xff;
          break;
        case 2:
          reconstructed = (value + up) & 0xff;
          break;
        case 3:
          reconstructed = (value + ((left + up) >> 1)) & 0xff;
          break;
        case 4:
          reconstructed = (value + paeth(left, up, upLeft)) & 0xff;
          break;
        default:
          throw new Error(`unsupported PNG filter ${filter} on row ${y}`);
      }
      pixels[dst + x] = reconstructed;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const src = i * channels;
    const dst = i * 4;
    if (channels === 4) {
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src + 1];
      rgba[dst + 2] = pixels[src + 2];
      rgba[dst + 3] = pixels[src + 3];
    } else if (channels === 3) {
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src + 1];
      rgba[dst + 2] = pixels[src + 2];
      rgba[dst + 3] = 255;
    } else if (channels === 2) {
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src];
      rgba[dst + 2] = pixels[src];
      rgba[dst + 3] = pixels[src + 1];
    } else {
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src];
      rgba[dst + 2] = pixels[src];
      rgba[dst + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function luminance(image: PngImage): Float64Array {
  const out = new Float64Array(image.width * image.height);
  for (let i = 0; i < out.length; i++) {
    out[i] =
      0.299 * image.rgba[i * 4] +
      0.587 * image.rgba[i * 4 + 1] +
      0.114 * image.rgba[i * 4 + 2];
  }
  return out;
}

function globalSsim(a: Float64Array, b: Float64Array): number {
  const n = a.length;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;
  let varA = 0;
  let varB = 0;
  let cov = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    varA += da * da;
    varB += db * db;
    cov += da * db;
  }
  varA /= n;
  varB /= n;
  cov /= n;
  return (
    ((2 * meanA * meanB + SSIM_C1) * (2 * cov + SSIM_C2)) /
    ((meanA * meanA + meanB * meanB + SSIM_C1) *
      (varA + varB + SSIM_C2))
  );
}

/** Mean SSIM over non-overlapping 8x8 luminance windows. */
function windowedSsim(a: PngImage, b: PngImage): number {
  const width = a.width;
  const height = a.height;
  if (width < SSIM_WINDOW || height < SSIM_WINDOW) {
    return globalSsim(luminance(a), luminance(b));
  }
  const la = luminance(a);
  const lb = luminance(b);
  let total = 0;
  let windows = 0;
  for (let y = 0; y + SSIM_WINDOW <= height; y += SSIM_WINDOW) {
    for (let x = 0; x + SSIM_WINDOW <= width; x += SSIM_WINDOW) {
      let meanA = 0;
      let meanB = 0;
      for (let wy = 0; wy < SSIM_WINDOW; wy++) {
        const row = (y + wy) * width + x;
        for (let wx = 0; wx < SSIM_WINDOW; wx++) {
          meanA += la[row + wx];
          meanB += lb[row + wx];
        }
      }
      meanA /= SSIM_WINDOW * SSIM_WINDOW;
      meanB /= SSIM_WINDOW * SSIM_WINDOW;
      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let wy = 0; wy < SSIM_WINDOW; wy++) {
        const row = (y + wy) * width + x;
        for (let wx = 0; wx < SSIM_WINDOW; wx++) {
          const da = la[row + wx] - meanA;
          const db = lb[row + wx] - meanB;
          varA += da * da;
          varB += db * db;
          cov += da * db;
        }
      }
      const area = SSIM_WINDOW * SSIM_WINDOW;
      varA /= area;
      varB /= area;
      cov /= area;
      total +=
        ((2 * meanA * meanB + SSIM_C1) * (2 * cov + SSIM_C2)) /
        ((meanA * meanA + meanB * meanB + SSIM_C1) *
          (varA + varB + SSIM_C2));
      windows++;
    }
  }
  return total / windows;
}

/** Compare two decoded images at the same size. */
export function diffImages(
  a: PngImage,
  b: PngImage,
  tolerance = 3,
): DiffMetrics {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(
      `image dimensions differ: ${a.width}x${a.height} vs ${b.width}x${b.height}`,
    );
  }
  const pixelCount = a.width * a.height;
  const histogram = new Uint32Array(256);
  let changedPixels = 0;
  let alphaChangedPixels = 0;
  let sumAbs = 0;
  let maxAbs = 0;

  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    const dr = Math.abs(a.rgba[p] - b.rgba[p]);
    const dg = Math.abs(a.rgba[p + 1] - b.rgba[p + 1]);
    const db = Math.abs(a.rgba[p + 2] - b.rgba[p + 2]);
    const da = Math.abs(a.rgba[p + 3] - b.rgba[p + 3]);
    const pixelMax = Math.max(dr, dg, db);
    if (pixelMax > tolerance) changedPixels++;
    if (da > tolerance) alphaChangedPixels++;
    sumAbs += dr + dg + db;
    maxAbs = Math.max(maxAbs, pixelMax, da);
    histogram[dr]++;
    histogram[dg]++;
    histogram[db]++;
  }

  const channelCount = pixelCount * 3;
  const target = channelCount * 0.95;
  let cumulative = 0;
  let p95 = 0;
  for (let value = 0; value < histogram.length; value++) {
    cumulative += histogram[value];
    if (cumulative >= target) {
      p95 = value;
      break;
    }
  }

  return {
    width: a.width,
    height: a.height,
    changedPixels,
    changedPct: pixelCount === 0 ? 0 : (changedPixels / pixelCount) * 100,
    meanAbsError: channelCount === 0 ? 0 : sumAbs / channelCount,
    p95AbsError: p95,
    maxAbsError: maxAbs,
    alphaChangedPixels,
    ssim: windowedSsim(a, b),
  };
}

export function diffPngFiles(
  aPath: string,
  bPath: string,
  tolerance = 3,
): DiffMetrics {
  return diffImages(
    decodePng(readFileSync(aPath)),
    decodePng(readFileSync(bPath)),
    tolerance,
  );
}

function main(): void {
  const args = process.argv.slice(2);
  const positional: string[] = [];
  let out: string | null = null;
  let tolerance = 3;
  for (let i = 0; i < args.length; i++) {
    const value = args[i];
    if (value === "--out") {
      out = args[++i] ?? null;
      continue;
    }
    if (value === "--tolerance") {
      tolerance = Number(args[++i] ?? 3);
      continue;
    }
    if (!value.startsWith("--")) positional.push(value);
  }
  if (positional.length !== 2) {
    console.error(
      "usage: bun scripts/parity/diff.ts <a.png> <b.png> [--out report.json] [--tolerance 3]",
    );
    process.exitCode = 2;
    return;
  }
  const metrics = diffPngFiles(positional[0], positional[1], tolerance);
  const report = { a: positional[0], b: positional[1], ...metrics };
  if (out) writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(
    `SSIM ${metrics.ssim.toFixed(6)} · changed ${metrics.changedPct.toFixed(3)}% ` +
      `· MAE ${metrics.meanAbsError.toFixed(3)} · ${metrics.width}x${metrics.height}`,
  );
}

if (import.meta.main) main();
