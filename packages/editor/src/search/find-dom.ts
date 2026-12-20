/**
 * Small DOM constructors for the find panel. Kept out of the panel module so
 * the panel reads as behaviour (state, events, scan), not markup plumbing.
 */
import { createIconSvg } from "@workspace/ui/components/icons";

const ICON_NAMES = {
  search: "search",
  up: "arrow-up",
  down: "arrow-down",
  close: "x",
} as const;

export function icon(name: keyof typeof ICON_NAMES): SVGSVGElement {
  const el = createIconSvg(ICON_NAMES[name], { size: 16, stroke: 2 });
  if (!el) throw new Error(`Unknown find icon: ${name}`);
  return el;
}

export function button(
  className: string,
  label: string,
  ...children: (Node | string)[]
): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = className;
  // Custom (token-themed) tooltip, not the browser's native `title` bubble.
  el.dataset.tooltip = label;
  el.setAttribute("aria-label", label);
  for (const child of children) el.append(child);
  return el;
}

export function input(className: string, placeholder: string, ariaLabel: string): HTMLInputElement {
  const el = document.createElement("input");
  el.type = "text";
  el.className = className;
  el.placeholder = placeholder;
  el.setAttribute("aria-label", ariaLabel);
  el.setAttribute("spellcheck", "false");
  el.setAttribute("autocomplete", "off");
  el.setAttribute("autocapitalize", "off");
  return el;
}
