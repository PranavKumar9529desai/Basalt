import type { IconPart } from "./geometry";
import { resolveIconTarget } from "./target";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface IconOptions {
  size?: number;
  stroke?: number;
  className?: string;
  fill?: string;
  ariaLabel?: string;
}

/** Binds the SVG-document element factory once per document. */
export function createSvgElementFactory(
  doc: Document,
): (tag: string) => SVGElement {
  const create = doc.createElementNS.bind(doc);
  return (tag: string): SVGElement => create(SVG_NS, tag) as SVGElement;
}

function appendSvgPart(
  create: (tag: string) => SVGElement,
  parent: SVGElement,
  part: IconPart,
): void {
  const [tag, attrs, text] = part;
  const element = create(tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, value);
  }
  if (text !== undefined) element.textContent = text;
  parent.appendChild(element);
}

/** Builds an inline `<svg>` for any name accepted by the icon registry. */
export function createIconSvg(
  name: string | undefined,
  options: IconOptions = {},
  doc: Document = document,
): SVGSVGElement | null {
  const target = resolveIconTarget(name);
  if (!target) return null;
  const size = options.size ?? 16;
  const stroke = options.stroke ?? 1.75;
  const create = createSvgElementFactory(doc);
  const svg = create("svg") as SVGSVGElement;
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", target.frame.viewBox);
  svg.setAttribute("fill", options.fill ?? target.frame.fill);
  if (target.frame.stroke !== null) {
    svg.setAttribute("stroke", target.frame.stroke);
    svg.setAttribute("stroke-width", String(stroke));
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
  }
  svg.setAttribute("aria-hidden", "true");
  if (options.className) svg.setAttribute("class", options.className);
  if (options.ariaLabel) svg.setAttribute("aria-label", options.ariaLabel);

  for (const part of target.parts) {
    appendSvgPart(create, svg, part);
  }
  return svg;
}
