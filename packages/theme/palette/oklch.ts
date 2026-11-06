/**
 * OKLCH helpers for palette derivation.
 *
 * OKLCH is the generation space because each coordinate maps to one decision:
 * L is perceived lightness, C is colourfulness, H is hue. Equal steps in L look
 * like equal steps in lightness regardless of hue, which is what lets one
 * lightness ladder serve every theme hue (the same reason Tokens Studio/EDS and
 * Material's HCT build palettes this way).
 */
import { parseHex } from "../color";

export interface Lch {
  l: number;
  c: number;
  h: number;
}

function linearToSrgb(value: number): number {
  return value <= 0.0031308
    ? 12.92 * value
    : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

function oklabToLinear(l: number, a: number, b: number): [number, number, number] {
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

function inGamut(l: number, c: number, h: number): boolean {
  const rad = (h * Math.PI) / 180;
  return oklabToLinear(l, c * Math.cos(rad), c * Math.sin(rad)).every(
    (channel) => channel >= -1e-4 && channel <= 1 + 1e-4,
  );
}

/**
 * OKLCH → hex, reducing chroma (never L or H) until the colour fits sRGB.
 * Out-of-gamut accents are common on wide-hue themes, and clipping channels
 * would shift hue and lightness; shrinking chroma keeps the design intent.
 */
export function lchToHex({ l, c, h }: Lch): string {
  let chroma = Math.max(0, c);
  if (!inGamut(l, chroma, h)) {
    let lo = 0;
    let hi = chroma;
    for (let i = 0; i < 24; i += 1) {
      const mid = (lo + hi) / 2;
      if (inGamut(l, mid, h)) lo = mid;
      else hi = mid;
    }
    chroma = lo;
  }
  const rad = (h * Math.PI) / 180;
  const [r, g, b] = oklabToLinear(l, chroma * Math.cos(rad), chroma * Math.sin(rad));
  const to255 = (v: number) =>
    Math.round(Math.min(1, Math.max(0, linearToSrgb(Math.max(0, v)))) * 255);
  const hex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${hex(to255(r))}${hex(to255(g))}${hex(to255(b))}`;
}

/** Hex → OKLCH; `null` for non-hex values (themes may use color-mix). */
export function hexToLch(hex: string): Lch | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = lin(rgb.r);
  const g = lin(rgb.g);
  const b = lin(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(B, A) * 180) / Math.PI;
  return {
    l: L,
    c: Math.hypot(A, B),
    h: hue < 0 ? hue + 360 : hue,
  };
}

/**
 * Share of the anchor chroma a step keeps at lightness `l`. Chroma peaks near the
 * mid-tones and falls away at both ends, so canvases stay quiet and text keeps a
 * trace of the theme hue instead of turning into tinted candy.
 */
export function chromaEnvelope(l: number, mean: number, sigma = 2): number {
  return Math.exp((-25 / sigma) * (l - mean) ** 2);
}
