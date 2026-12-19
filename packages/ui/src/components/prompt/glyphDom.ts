import { glyphSvg, type GlyphName } from "../icons";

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
  const wrapper = document.createElement("div");
  wrapper.innerHTML = glyphSvg(name, options.size ?? 16, options.stroke ?? 1.75);
  const svg = wrapper.firstElementChild as SVGSVGElement;
  if (options.className) svg.setAttribute("class", options.className);
  if (options.fill) svg.setAttribute("fill", options.fill);
  if (options.ariaLabel) {
    svg.setAttribute("aria-label", options.ariaLabel);
  }
  return svg;
}
