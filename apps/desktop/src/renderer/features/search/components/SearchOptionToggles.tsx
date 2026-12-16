import { Toggle, ToggleGroup } from "@workspace/ui/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";

import type { SearchOptions } from "../types";

interface SearchOptionToggleProps {
  option: keyof SearchOptions;
  active: boolean;
  label: string;
  tip: string;
  children: React.ReactNode;
}

/** One search-option toggle (Aa / whole-word / regex) with Tooltip, not title=. */
function SearchOptionToggle({
  option,
  active,
  label,
  tip,
  children,
}: SearchOptionToggleProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            value={option}
            aria-label={label}
            className={cn(
              "h-6 w-6 rounded-[var(--sat-radius-sm)] border-0 bg-transparent sat-type-label font-semibold hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)] data-[pressed]:border-transparent data-[pressed]:bg-[var(--sat-surface-2)] data-[pressed]:text-[var(--sat-accent-primary)]",
              active
                ? "text-[var(--sat-accent-primary)]"
                : "text-[var(--sat-text-muted)]",
            )}
          >
            {children}
          </Toggle>
        }
      />
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  );
}

interface SearchOptionTogglesProps {
  searchOptions: SearchOptions;
  toggleSearchOption: (key: keyof SearchOptions) => void;
}

const SEARCH_OPTIONS: {
  option: keyof SearchOptions;
  label: string;
  tip: string;
  glyph: string;
}[] = [
  {
    option: "caseSensitive",
    label: "Match case",
    tip: "Match case (Aa)",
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
    tip: "Use regular expression (.*)",
    glyph: ".*",
  },
];

/** Aa / whole-word / regex toggles shared by modal + dock (one copy). */
export function SearchOptionToggles({
  searchOptions,
  toggleSearchOption,
}: SearchOptionTogglesProps) {
  const active = SEARCH_OPTIONS.filter(
    ({ option }) => !!searchOptions[option],
  ).map(({ option }) => option);

  return (
    <ToggleGroup
      name="Search options"
      multiple
      value={active}
      onValueChange={(next) => {
        for (const { option } of SEARCH_OPTIONS) {
          if (active.includes(option) !== next.includes(option)) {
            toggleSearchOption(option);
          }
        }
      }}
      className="shrink-0 gap-0.5"
    >
      {SEARCH_OPTIONS.map(({ option, label, tip, glyph }) => (
        <SearchOptionToggle
          key={option}
          option={option}
          active={!!searchOptions[option]}
          label={label}
          tip={tip}
        >
          {glyph}
        </SearchOptionToggle>
      ))}
    </ToggleGroup>
  );
}
