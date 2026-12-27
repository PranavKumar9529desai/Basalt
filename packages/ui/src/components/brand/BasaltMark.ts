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

type FacetRole = "top" | "left" | "right";

interface FacetSpec {
  readonly points: string;
  readonly role: FacetRole;
}

/**
 * Stepped Basalt Monolith — three tightly fused hexagonal basalt columns on a
 * 60-degree isometric grid (back-center tall, front-left medium, front-right
 * short) with physically consistent top-down lighting across both dark and
 * light polarities and a restrained theme-adaptive inner seam.
 */
const MONOLITH_FACETS: readonly FacetSpec[] = [
  // Back-center tall column (non-overlapping against front columns)
  { points: "16,2.5 22.2,6.1 16,9.7 9.8,6.1", role: "top" },
  { points: "9.8,6.1 16,9.7 16,14.4 9.8,10.8", role: "left" },
  { points: "22.2,6.1 22.2,15.2 16,18.8 16,9.7", role: "right" },
  // Front-left medium column
  { points: "9.8,10.8 16,14.4 9.8,18 3.6,14.4", role: "top" },
  { points: "3.6,14.4 9.8,18 9.8,28.8 3.6,25.2", role: "left" },
  { points: "16,14.4 16,25.2 9.8,28.8 9.8,18", role: "right" },
  // Front-right short column
  { points: "22.2,15.2 28.4,18.8 22.2,22.4 16,18.8", role: "top" },
  { points: "16,18.8 22.2,22.4 22.2,28.8 16,25.2", role: "left" },
  { points: "28.4,18.8 28.4,25.2 22.2,28.8 22.2,22.4", role: "right" },
];

/**
 * Polarity-consistent top-down lighting:
 * - Dark themes (light ink on dark ground): top = brightest, right = shadow.
 * - Light themes (dark ink on light ground): invert ink alpha so top stays
 *   lightest and right stays darkest shadow instead of a photo-negative.
 */
const MONOLITH_STYLE = [
  ".basalt-monolith .basalt-facet-top{fill:currentColor;fill-opacity:.96}",
  ".basalt-monolith .basalt-facet-left{fill:currentColor;fill-opacity:.60}",
  ".basalt-monolith .basalt-facet-right{fill:currentColor;fill-opacity:.34}",
  ".basalt-monolith .basalt-seam{stroke:var(--sat-accent-primary);stroke-width:1.45;stroke-linecap:round}",
  '[data-theme-mode="light"] .basalt-monolith .basalt-facet-top,.theme-light .basalt-monolith .basalt-facet-top,[data-theme="light"] .basalt-monolith .basalt-facet-top{fill-opacity:.28;stroke:currentColor;stroke-opacity:.18;stroke-width:.35;stroke-linejoin:round}',
  '[data-theme-mode="light"] .basalt-monolith .basalt-facet-left,.theme-light .basalt-monolith .basalt-facet-left,[data-theme="light"] .basalt-monolith .basalt-facet-left{fill-opacity:.62}',
  '[data-theme-mode="light"] .basalt-monolith .basalt-facet-right,.theme-light .basalt-monolith .basalt-facet-right,[data-theme="light"] .basalt-monolith .basalt-facet-right{fill-opacity:.92}',
  '[data-theme-mode="light"] .basalt-monolith .basalt-seam,.theme-light .basalt-monolith .basalt-seam,[data-theme="light"] .basalt-monolith .basalt-seam{stroke-width:1.6}',
].join("");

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

  const classes = options.className
    ? `basalt-monolith ${options.className}`
    : "basalt-monolith";
  svg.setAttribute("class", classes);

  const style = document.createElementNS(SVG_NS, "style");
  style.textContent = MONOLITH_STYLE;
  svg.appendChild(style);

  for (const facet of MONOLITH_FACETS) {
    const poly = document.createElementNS(SVG_NS, "polygon");
    poly.setAttribute("points", facet.points);
    poly.setAttribute("class", `basalt-facet-${facet.role}`);
    svg.appendChild(poly);
  }

  const seam = document.createElementNS(SVG_NS, "line");
  seam.setAttribute("x1", "16");
  seam.setAttribute("y1", "14.8");
  seam.setAttribute("x2", "16");
  seam.setAttribute("y2", "18.3");
  seam.setAttribute("class", "basalt-seam");
  svg.appendChild(seam);

  return svg;
}
