export type MarkSize =
  | "xs"
  | "sm"
  | "md"
  | "lg"
  | "xl"
  | "2xl"
  | "3xl"
  | "4xl"
  | "5xl"
  | "6xl"
  | "7xl";

const SVG_NS = "http://www.w3.org/2000/svg";

interface FacetSpec {
  readonly points: string;
  readonly opacity?: string;
}

/**
 * Stepped Basalt Monolith — three tightly fused hexagonal basalt columns on a
 * 60-degree isometric grid (back-center tall, front-left medium, front-right
 * short) with a restrained inner accent seam.
 */
const MONOLITH_FACETS: readonly FacetSpec[] = [
  // Back-center tall column
  { points: "16,2.5 22.2,6.1 16,9.7 9.8,6.1" },
  { points: "9.8,6.1 16,9.7 16,18.2 9.8,14.6", opacity: "0.58" },
  { points: "22.2,6.1 22.2,14.6 16,18.2 16,9.7", opacity: "0.34" },
  // Front-left medium column
  { points: "9.8,10.8 16,14.4 9.8,18 3.6,14.4" },
  { points: "3.6,14.4 9.8,18 9.8,28.8 3.6,25.2", opacity: "0.62" },
  { points: "16,14.4 16,25.2 9.8,28.8 9.8,18", opacity: "0.36" },
  // Front-right short column
  { points: "22.2,15.2 28.4,18.8 22.2,22.4 16,18.8" },
  { points: "16,18.8 22.2,22.4 22.2,28.8 16,25.2", opacity: "0.58" },
  { points: "28.4,18.8 28.4,25.2 22.2,28.8 22.2,22.4", opacity: "0.34" },
];

export interface BasaltMarkOptions {
  readonly size?: number;
  readonly className?: string;
  readonly ariaLabel?: string;
}

export function createBasaltMarkIcon(size = 20): SVGSVGElement {
  return createBasaltMarkElement({
    size,
    className: "workspace-ribbon-brand-mark",
  });
}

export function createBasaltMarkElement(
  options: BasaltMarkOptions = {},
): SVGSVGElement {
  const size = options.size ?? 20;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("fill", "none");

  if (options.ariaLabel) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", options.ariaLabel);
  } else {
    svg.setAttribute("aria-hidden", "true");
  }

  if (options.className) {
    svg.setAttribute("class", options.className);
  }

  for (const facet of MONOLITH_FACETS) {
    const poly = document.createElementNS(SVG_NS, "polygon");
    poly.setAttribute("points", facet.points);
    poly.setAttribute("fill", "currentColor");
    if (facet.opacity) {
      poly.setAttribute("fill-opacity", facet.opacity);
    }
    svg.appendChild(poly);
  }

  // Subtle theme-adaptive ember seam tucked into the inner valley
  const seam = document.createElementNS(SVG_NS, "line");
  seam.setAttribute("x1", "16");
  seam.setAttribute("y1", "14.4");
  seam.setAttribute("x2", "16");
  seam.setAttribute("y2", "18.8");
  seam.setAttribute("stroke", "var(--sat-accent-primary)");
  seam.setAttribute("stroke-width", "1.65");
  seam.setAttribute("stroke-linecap", "round");
  svg.appendChild(seam);

  return svg;
}
