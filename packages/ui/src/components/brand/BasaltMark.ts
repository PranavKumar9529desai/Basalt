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

export type BasaltMarkVariant = "filled" | "outline";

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

const OUTLINE_POLYGONS: readonly string[] = [
  "10.55,6.50 13.28,3.67 18.73,3.67 21.45,6.50 18.73,9.33 13.28,9.33",
  "5.10,14.10 7.83,11.27 13.28,11.27 16.00,14.10 13.28,16.93 7.83,16.93",
  "16.00,18.20 18.72,15.37 24.18,15.37 26.90,18.20 24.18,21.03 18.72,21.03",
];

const OUTLINE_POLYLINES: readonly string[] = [
  "5.10,14.10 5.10,25.50 7.83,28.33 13.28,28.33 16.00,25.50",
  "16.00,18.20 16.00,25.50 18.72,28.33 24.18,28.33 26.90,25.50 26.90,18.20",
];

const OUTLINE_LINES: readonly (readonly [string, string, string, string])[] = [
  ["10.55", "6.50", "10.55", "11.27"],
  ["13.28", "9.33", "13.28", "11.27"],
  ["18.73", "9.33", "18.73", "15.37"],
  ["21.45", "6.50", "21.45", "15.37"],
  ["7.83", "16.93", "7.83", "28.33"],
  ["13.28", "16.93", "13.28", "28.33"],
  ["18.72", "21.03", "18.72", "28.33"],
  ["24.18", "21.03", "24.18", "28.33"],
];

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function appendOutlineMark(svg: SVGSVGElement): void {
  const uid = (
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)
  ).slice(0, 8);
  const glowId = `basalt-outline-glow-${uid}`;
  const clipId = `basalt-outline-clip-${uid}`;

  const defs = svgEl("defs", {});
  const grad = svgEl("radialGradient", {
    id: glowId,
    cx: "16.0",
    cy: "16.15",
    r: "3.2",
    gradientUnits: "userSpaceOnUse",
  });
  grad.append(
    svgEl("stop", {
      offset: "0%",
      "stop-color": "var(--sat-accent-primary)",
      "stop-opacity": "0.65",
    }),
    svgEl("stop", {
      offset: "55%",
      "stop-color": "var(--sat-accent-primary)",
      "stop-opacity": "0.20",
    }),
    svgEl("stop", {
      offset: "100%",
      "stop-color": "var(--sat-accent-primary)",
      "stop-opacity": "0",
    }),
  );
  const clip = svgEl("clipPath", { id: clipId });
  clip.appendChild(
    svgEl("polygon", {
      points: "16.0,14.1 18.73,9.33 18.73,15.37 16.0,18.2",
    }),
  );
  defs.append(grad, clip);
  svg.appendChild(defs);

  svg.appendChild(
    svgEl("circle", {
      cx: "16.0",
      cy: "16.15",
      r: "3.2",
      fill: `url(#${glowId})`,
      "clip-path": `url(#${clipId})`,
    }),
  );
  svg.appendChild(
    svgEl("line", {
      x1: "16.00",
      y1: "14.65",
      x2: "16.00",
      y2: "17.65",
      stroke: "var(--sat-accent-primary)",
      "stroke-width": "1.25",
      "stroke-linecap": "round",
    }),
  );

  const g = svgEl("g", {
    stroke: "currentColor",
    "stroke-width": "1.05",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    fill: "none",
  });
  for (const points of OUTLINE_POLYGONS) {
    g.appendChild(svgEl("polygon", { points }));
  }
  for (const points of OUTLINE_POLYLINES) {
    g.appendChild(svgEl("polyline", { points }));
  }
  for (const [x1, y1, x2, y2] of OUTLINE_LINES) {
    g.appendChild(svgEl("line", { x1, y1, x2, y2 }));
  }
  svg.appendChild(g);
}

export interface BasaltMarkOptions {
  readonly size?: number;
  readonly className?: string;
  readonly ariaLabel?: string;
  readonly variant?: BasaltMarkVariant;
}

/** Ribbon-sized transparent outline mark matching neighboring UI icon strokes. */
export function createBasaltMarkIcon(size = 20): SVGSVGElement {
  return createBasaltMarkElement({
    size,
    className: "workspace-ribbon-brand-mark",
    variant: "outline",
  });
}

export function createBasaltMarkElement(
  options: BasaltMarkOptions = {},
): SVGSVGElement {
  const size = options.size ?? 20;
  const variant = options.variant ?? "filled";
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

  if (variant === "outline") {
    svg.setAttribute(
      "class",
      options.className
        ? `basalt-monolith basalt-monolith-outline ${options.className}`
        : "basalt-monolith basalt-monolith-outline",
    );
    appendOutlineMark(svg);
    return svg;
  }

  svg.setAttribute(
    "class",
    options.className ? `basalt-monolith ${options.className}` : "basalt-monolith",
  );

  const style = document.createElementNS(SVG_NS, "style");
  style.textContent = MONOLITH_STYLE;
  svg.appendChild(style);

  for (const facet of MONOLITH_FACETS) {
    svg.appendChild(
      svgEl("polygon", {
        points: facet.points,
        class: `basalt-facet-${facet.role}`,
      }),
    );
  }

  svg.appendChild(
    svgEl("line", {
      x1: "16",
      y1: "14.8",
      x2: "16",
      y2: "18.3",
      class: "basalt-seam",
    }),
  );

  return svg;
}
