import type { ReactNode } from "react";
import { glyphSvg } from "../icons";
import { renderReactNode } from "./nodeDom";

export interface PromptFooterHint {
  icon: ReactNode | Node;
  label: string;
}

function iconNode(name: Parameters<typeof glyphSvg>[0], size = 10): HTMLElement {
  const wrap = document.createElement("span");
  wrap.innerHTML = glyphSvg(name, size, 1.75);
  return wrap.firstElementChild as HTMLElement;
}

function defaultHints(): PromptFooterHint[] {
  const arrows = document.createElement("span");
  arrows.className = "flex items-center gap-0.5";
  arrows.appendChild(iconNode("arrow-up"));
  arrows.appendChild(iconNode("arrow-down"));
  const enter = document.createElement("span");
  enter.innerHTML = glyphSvg("corner-down-left", 10, 1.75);
  const esc = document.createElement("span");
  esc.className = "px-1 py-0.5 rounded sat-type-micro uppercase";
  esc.textContent = "esc";
  return [
    { icon: arrows, label: "to navigate" },
    { icon: enter.firstElementChild as HTMLElement, label: "to open" },
    { icon: esc, label: "to dismiss" },
  ];
}

export class PromptFooter {
  readonly element: HTMLDivElement;
  private hints: readonly PromptFooterHint[];
  private signature = "";

  constructor(hints?: readonly PromptFooterHint[]) {
    this.element = document.createElement("div");
    this.element.className =
      "flex shrink-0 flex-wrap justify-center items-center gap-x-6 gap-y-1 px-4 py-2.5 w-full";
    this.hints = hints ?? defaultHints();
    this.render();
  }

  private hintSignature(hints: readonly PromptFooterHint[]): string {
    return hints.map((hint) => hint.label).join("\u0000");
  }

  private render(): void {
    this.signature = this.hintSignature(this.hints);
    const nodes: Node[] = [];
    for (const hint of this.hints) {
      const row = document.createElement("div");
      row.className =
        "flex items-center gap-1.5 sat-type-micro text-muted-foreground font-medium";
      if (hint.icon instanceof Node) {
        row.appendChild(hint.icon.cloneNode(true));
      } else {
        row.appendChild(renderReactNode(hint.icon as ReactNode));
      }
      if (hint.label) {
        const label = document.createElement("span");
        label.textContent = hint.label;
        row.appendChild(label);
      }
      nodes.push(row);
    }
    this.element.replaceChildren(...nodes);
  }

  setHints(hints?: readonly PromptFooterHint[]): void {
    const next = hints ?? defaultHints();
    const nextSignature = this.hintSignature(next);
    if (nextSignature === this.signature && next.length === this.hints.length) {
      this.hints = next;
      return;
    }
    this.hints = next;
    this.render();
  }

  destroy(): void {
    this.element.remove();
  }
}

export function createPromptFooter(hints?: readonly PromptFooterHint[]): PromptFooter {
  return new PromptFooter(hints);
}
