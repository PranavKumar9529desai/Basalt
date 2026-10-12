import { Button } from "@workspace/ui/components/ui/button";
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
  onToggle: (key: keyof SearchOptions) => void;
  label: string;
  tip: string;
  children: React.ReactNode;
}

/** One search-option toggle (Aa / whole-word / regex) with Tooltip, not title=. */
export function SearchOptionToggle({
  option,
  active,
  onToggle,
  label,
  tip,
  children,
}: SearchOptionToggleProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onToggle(option)}
            aria-label={label}
            aria-pressed={active}
            className={cn(
              "h-6 w-6 text-[11px] font-semibold hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]",
              active
                ? "bg-[var(--sat-surface-2)] text-[var(--sat-accent-primary)]"
                : "text-[var(--sat-text-muted)]",
            )}
          >
            {children}
          </Button>
        }
      />
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  );
}

interface SearchOptionTogglesProps {
  searchOptions: SearchOptions;
  toggleSearchOption: (key: keyof SearchOptions) => void;
  className?: string;
}

/** Aa / whole-word / regex toggles shared by modal + dock (one copy). */
export function SearchOptionToggles({
  searchOptions,
  toggleSearchOption,
  className,
}: SearchOptionTogglesProps) {
  return (
    <div className={cn("flex shrink-0 items-center gap-0.5", className)}>
      <SearchOptionToggle
        option="caseSensitive"
        active={!!searchOptions.caseSensitive}
        onToggle={toggleSearchOption}
        label="Match case"
        tip="Match case (Aa)"
      >
        Aa
      </SearchOptionToggle>
      <SearchOptionToggle
        option="wholeWord"
        active={!!searchOptions.wholeWord}
        onToggle={toggleSearchOption}
        label="Match whole word"
        tip="Match whole word"
      >
        W
      </SearchOptionToggle>
      <SearchOptionToggle
        option="regex"
        active={!!searchOptions.regex}
        onToggle={toggleSearchOption}
        label="Use regular expression"
        tip="Use regular expression (.*)"
      >
        .*
      </SearchOptionToggle>
    </div>
  );
}
