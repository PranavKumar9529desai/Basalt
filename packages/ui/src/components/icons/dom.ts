import { customIconParts } from "./customIcons";
import { GLYPHS } from "./glyphs";
import { OBSIDIAN_GLYPH_MARKUP } from "./ObsidianIcons";
import { resolveIconTarget } from "./target";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface IconDomOptions {
  size?: number;
  stroke?: number;
  className?: string;
  fill?: string;
  ariaLabel?: string;
}

/** A registry glyph by name, rendered as DOM without React. */
export interface GlyphIconDescriptor extends IconDomOptions {
  kind: "glyph";
  name: string;
}

/** A detached DOM node cloned into each prompt slot. */
export interface NodeIconDescriptor {
  kind: "node";
  node: Node;
}

/** Concrete framework-free adornment accepted by the prompt stack. */
export type IconDescriptor = GlyphIconDescriptor | NodeIconDescriptor;

function appendSvgPart(
  doc: Document,
  parent: SVGElement,
  part:
    | readonly [string, Readonly<Record<string, string>>]
    | readonly [string, Readonly<Record<string, string>>, string],
): void {
  const [tag, attrs, text] = part as readonly [
    string,
    Readonly<Record<string, string>>,
    string | undefined,
  ];
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, value);
  }
  if (text !== undefined) element.textContent = text;
  parent.appendChild(element);
}

/** Builds an inline `<svg>` for any name accepted by the icon registry. */
export function createIconSvg(
  name: string | undefined,
  options: IconDomOptions = {},
  doc: Document = document,
): SVGSVGElement | null {
  const target = resolveIconTarget(name);
  if (!target) return null;
  const size = options.size ?? 16;
  const stroke = options.stroke ?? 1.75;
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", options.fill ?? "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(stroke));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (options.className) svg.setAttribute("class", options.className);
  if (options.ariaLabel) svg.setAttribute("aria-label", options.ariaLabel);

  if (target.kind === "glyph") {
    for (const part of GLYPHS[target.name]) {
      appendSvgPart(doc, svg, part);
    }
  } else if (target.kind === "custom") {
    for (const part of customIconParts(target.name) ?? []) {
      appendSvgPart(doc, svg, part);
    }
  } else {
    svg.innerHTML = OBSIDIAN_GLYPH_MARKUP[target.name];
  }
  return svg;
}

/** Renders an icon descriptor to a fresh detached node (or empty fragment). */
export function renderIconDescriptor(
  descriptor: IconDescriptor | null | undefined,
  doc: Document = document,
): Node {
  if (!descriptor || typeof descriptor !== "object") {
    return doc.createDocumentFragment();
  }
  if (descriptor.kind === "node") {
    const node = descriptor.node;
    if (node && typeof node.cloneNode === "function") {
      return node.cloneNode(true);
    }
    return doc.createDocumentFragment();
  }
  if (descriptor.kind === "glyph") {
    return (
      createIconSvg(descriptor.name, descriptor, doc) ??
      doc.createDocumentFragment()
    );
  }
  return doc.createDocumentFragment();
}
