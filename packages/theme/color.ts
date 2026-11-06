/**
 * Colour math for the token gates: sRGB parsing, CIE L* and APCA lightness
 * contrast (Lc, the WCAG-3 candidate metric).
 *
 * APCA is used instead of WCAG 2.x on purpose: the 2.x ratio overstates
 * contrast for dark colours to the point that a "passing" 4.5:1 pair can be
 * unreadable, which is exactly how the dark-authored heading token went
 * unnoticed on light themes. Lc is perceptually uniform, so one floor means the
 * same thing in every theme — including the asymmetry that light text on a dark
 * background needs a higher value than the reverse.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** `#rgb`, `#rrggbb` and `#rrggbbaa` (alpha ignored) → channels; `null` if not a hex colour. */
export function parseHex(value: unknown): Rgb | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "");
  if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/i.test(hex)) return null;
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex.slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

/** APCA screen luminance; the 0.022 floor is the black soft-clamp from the spec. */
function apcaLuminance({ r, g, b }: Rgb): number {
  const linear =
    Math.pow(r / 255, 2.4) * 0.2126729 +
    Math.pow(g / 255, 2.4) * 0.7151522 +
    Math.pow(b / 255, 2.4) * 0.072175;
  return linear > 0.022 ? linear : linear + Math.pow(0.022 - linear, 1.414);
}

/** APCA Lc for a text/background pair. Sign carries polarity: light-on-dark is negative. */
export function apcaLc(fg: string, bg: string): number {
  const fgRgb = parseHex(fg);
  const bgRgb = parseHex(bg);
  if (!fgRgb || !bgRgb) return 0;

  const fgY = apcaLuminance(fgRgb);
  const bgY = apcaLuminance(bgRgb);
  if (Math.abs(bgY - fgY) < 0.0005) return 0;

  if (bgY > fgY) {
    const sapc = (Math.pow(bgY, 0.56) - Math.pow(fgY, 0.57)) * 1.14;
    return sapc < 0.027 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (Math.pow(bgY, 0.65) - Math.pow(fgY, 0.62)) * 1.14;
  return sapc > -0.027 ? 0 : (sapc + 0.027) * 100;
}

/** APCA floors are stated as positive magnitudes; every gate compares this. */
export function contrast(fg: string, bg: string): number {
  return Math.abs(apcaLc(fg, bg));
}

/** CIE L* (0–100); the perceptual lightness used to gate surface depth steps. */
export function lstar(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const lin = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const y = 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}
