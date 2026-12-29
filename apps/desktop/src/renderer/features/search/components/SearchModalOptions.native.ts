import {
  mountVanillaToggle,
  mountVanillaTooltip,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";

import type { SearchOptions } from "../types";

const OPTION_TOGGLE_CLASS =
  "inline-flex h-6 min-w-6 px-1.5 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border-0 bg-transparent font-mono sat-type-micro font-medium text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] data-[pressed]:border-transparent data-[pressed]:bg-[var(--sat-wash-accent)] data-[pressed]:text-[var(--sat-accent-primary)]";

const SEARCH_OPTIONS: readonly {
  option: keyof SearchOptions;
  label: string;
  tip: string;
  glyph: string;
}[] = [
  {
    option: "caseSensitive",
    label: "Match case",
    tip: "Match case",
    glyph: "Aa",
  },
  {
    option: "wholeWord",
    label: "Match whole word",
    tip: "Match whole word",
    glyph: "W",
  },
  {
    option: "regex",
    label: "Use regular expression",
    tip: "Use regular expression",
    glyph: ".*",
  },
];

interface OptionRecord {
  readonly entry: (typeof SEARCH_OPTIONS)[number];
  readonly toggle: ReturnType<typeof mountVanillaToggle>;
  readonly tip: VanillaTooltip;
}

export interface SearchOptionsHandle {
  readonly element: HTMLDivElement;
  update(options: SearchOptions): void;
  destroy(): void;
}

export function mountSearchOptions(
  onToggle: (key: keyof SearchOptions) => void,
): SearchOptionsHandle {
  const element = document.createElement("div");
  element.className =
    "mr-2 shrink-0 inline-flex items-center gap-0.5 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[color-mix(in_oklch,var(--sat-text-primary)_3%,transparent)] p-0.5";
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Search options");

  const records: OptionRecord[] = SEARCH_OPTIONS.map((entry) => {
    const toggle = mountVanillaToggle({
      ariaLabel: entry.label,
      pressed: false,
      className: OPTION_TOGGLE_CLASS,
      onPressedChange: () => onToggle(entry.option),
    });
    toggle.element.textContent = entry.glyph;
    const tip = mountVanillaTooltip({
      triggerEl: toggle.element,
      text: entry.tip,
      side: "bottom",
    });
    element.appendChild(toggle.element);
    return { entry, toggle, tip };
  });

  return {
    element,
    update(options) {
      for (const record of records) {
        record.toggle.update({
          pressed: Boolean(options[record.entry.option]),
        });
      }
    },
    destroy() {
      for (const record of records) {
        record.tip.destroy();
        record.toggle.destroy();
      }
    },
  };
}
