/**
 * Small DOM helpers shared by the native kanban components: class joining,
 * icons, highlighted text and menu-item marker annotation.
 */
import { createIconSvg, type IconOptions } from "@workspace/icons";
import { createHighlightedTextElement } from "@workspace/ui/components/prompt";
import type { VanillaMenu } from "@workspace/ui/components/ui/vanilla-primitive";

export function cx(
  ...parts: Array<string | false | null | undefined>
): string {
  return parts.filter(Boolean).join(" ");
}

export function appendIcon(
  parent: HTMLElement,
  name: string,
  options: IconOptions = {},
): SVGSVGElement | null {
  const icon = createIconSvg(name, options);
  if (icon) parent.appendChild(icon);
  return icon;
}

export function setHighlightedText(
  parent: HTMLElement,
  text: string,
  query: string,
): void {
  parent.replaceChildren();
  if (query.trim().length > 0) {
    parent.appendChild(createHighlightedTextElement({ text, query }));
  } else {
    parent.appendChild(document.createTextNode(text));
  }
}

export function annotateMenuItem(
  menu: VanillaMenu,
  label: string,
  attrs: Record<string, string>,
): void {
  const content = menu.content;
  if (!content) return;
  for (const element of content.querySelectorAll<HTMLElement>(
    '[role="menuitem"]',
  )) {
    if ((element.textContent ?? "").trim() !== label) continue;
    for (const [name, value] of Object.entries(attrs)) {
      element.setAttribute(name, value);
    }
  }
}
