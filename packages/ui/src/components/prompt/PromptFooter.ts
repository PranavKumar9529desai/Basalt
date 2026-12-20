import { createIconSvg, type IconName } from "../icons";

export interface PromptFooterHint {
  label: string;
  icon?: IconName;
  icons?: readonly IconName[];
  keys?: readonly string[];
  keysStyle?: "plain" | "chip";
}

function appendIcons(row: HTMLElement, hints: readonly IconName[]): void {
  if (hints.length === 0) return;
  if (hints.length === 1) {
    const icon = createIconSvg(hints[0], { size: 10 });
    if (icon) row.appendChild(icon);
    return;
  }
  const group = document.createElement("span");
  group.className = "flex items-center gap-0.5";
  for (const name of hints) {
    const icon = createIconSvg(name, { size: 10 });
    if (icon) group.appendChild(icon);
  }
  if (group.childNodes.length > 0) row.appendChild(group);
}

function appendKeys(
  row: HTMLElement,
  keys: readonly string[],
  style: "plain" | "chip" = "plain",
): void {
  if (keys.length === 0) return;
  const key = document.createElement("span");
  key.className =
    style === "chip"
      ? "flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 sat-type-micro font-mono leading-none"
      : "px-1.5 py-0.5 rounded sat-type-micro uppercase";
  key.textContent = keys.join("");
  row.appendChild(key);
}

const DEFAULT_HINTS: readonly PromptFooterHint[] = [
  { icons: ["arrow-up", "arrow-down"], label: "to navigate" },
  { icon: "corner-down-left", label: "to open" },
  { keys: ["esc"], label: "to dismiss" },
];

function sameHints(
  a: readonly PromptFooterHint[],
  b: readonly PromptFooterHint[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every((hint, index) => {
    const other = b[index];
    return (
      hint.label === other.label &&
      hint.icon === other.icon &&
      hint.icons?.join(",") === other.icons?.join(",") &&
      hint.keys?.join(",") === other.keys?.join(",") &&
      hint.keysStyle === other.keysStyle
    );
  });
}

export class PromptFooter {
  readonly element: HTMLDivElement;
  private hints: readonly PromptFooterHint[];

  constructor(hints?: readonly PromptFooterHint[]) {
    this.element = document.createElement("div");
    this.element.className =
      "flex shrink-0 flex-wrap justify-center items-center gap-x-6 gap-y-1 px-4 py-2.5 w-full";
    this.hints = hints ?? DEFAULT_HINTS;
    this.render();
  }

  private render(): void {
    const nodes: Node[] = [];
    for (const hint of this.hints) {
      const row = document.createElement("div");
      row.className =
        "flex items-center gap-1.5 sat-type-micro text-muted-foreground font-medium";
      appendIcons(row, hint.icons ?? (hint.icon ? [hint.icon] : []));
      appendKeys(row, hint.keys ?? [], hint.keysStyle);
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
    const next = hints ?? DEFAULT_HINTS;
    if (sameHints(next, this.hints)) return;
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
