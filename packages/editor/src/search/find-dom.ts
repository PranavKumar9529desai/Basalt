/**
 * Small DOM constructors for the find panel. Kept out of the panel module so
 * the panel reads as behaviour (state, events, scan), not markup plumbing.
 */
const ICON_PATHS = {
  search:
    '<circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line>',
  up: '<polyline points="6 15 12 9 18 15"></polyline>',
  down: '<polyline points="6 9 12 15 18 9"></polyline>',
  close: '<line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line>',
} as const;

export function icon(name: keyof typeof ICON_PATHS): SVGSVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("width", "16");
  el.setAttribute("height", "16");
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", "2");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = ICON_PATHS[name];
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
