import { createSvgElementFactory } from "./dom";

/** Obsidian's `sidebar-toggle-button-icon` (bar widens when expanded). */
export function createDockToggleIcon(
  side: "left" | "right",
  expanded: boolean,
  size = 16,
  doc: Document = document,
): SVGSVGElement {
  const create = createSvgElementFactory(doc);
  const svg = create("svg") as SVGSVGElement;
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (side === "right") svg.style.transform = "scale(-1, 1)";

  const frame = create("rect");
  frame.setAttribute("x", "1");
  frame.setAttribute("y", "2");
  frame.setAttribute("width", "22");
  frame.setAttribute("height", "20");
  frame.setAttribute("rx", "4");
  svg.appendChild(frame);

  const bar = create("rect");
  bar.setAttribute("x", "4");
  bar.setAttribute("y", "5");
  bar.setAttribute("width", String(expanded ? 5.8 : 2));
  bar.setAttribute("height", "14");
  bar.setAttribute("rx", "2");
  bar.setAttribute("fill", "currentColor");
  bar.setAttribute("stroke", "none");
  bar.setAttribute("class", "workspace-dock-toggle-bar");
  svg.appendChild(bar);
  return svg;
}
