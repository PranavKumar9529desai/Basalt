import { createIconSvg, type GlyphName } from "../icons";

export interface GlyphDomOptions {
  size?: number;
  stroke?: number;
  className?: string;
  fill?: string;
  ariaLabel?: string;
}

/** Builds the same inline SVG glyph markup as the React `Icon` adapter. */
export function createGlyphSvg(
  name: GlyphName,
  options: GlyphDomOptions = {},
): SVGSVGElement {
  const svg = createIconSvg(name, options);
  if (!svg) throw new Error(`Unknown glyph: ${name}`);
  return svg;
}
