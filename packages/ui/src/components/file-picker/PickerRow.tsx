import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { memo, type MouseEvent } from "react";

import type { PickerCandidate } from "./types";

export interface PickerRowProps {
  candidate: PickerCandidate;
  isSelected: boolean;
  optionId: string;
  query: string;
  onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}

export const PickerRow = memo(function PickerRow({
  candidate,
  isSelected,
  optionId,
  query,
  onSelect,
}: PickerRowProps) {
  const badge = candidate.badge && (
    <span className="ml-1.5 inline-block shrink-0 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 align-baseline sat-type-micro font-medium leading-none text-[var(--sat-text-muted)]">
      {candidate.badge}
    </span>
  );
  const title = (
    <span className="font-medium text-[var(--sat-text-primary)]">
      <HighlightedText
        text={candidate.title}
        query={query}
        indices={candidate.highlights}
      />
    </span>
  );

  return (
    <Button
      id={optionId}
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows cannot be native options; the listbox owns focus
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      tabIndex={-1}
      className={[
        "suggestion-item flex h-auto min-h-[42px] w-full items-center justify-start gap-2 rounded-lg border-0 px-3 py-2 text-left whitespace-normal transition-colors",
        isSelected
          ? "is-selected bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          : "hover:bg-[var(--sat-surface-2)]",
      ].join(" ")}
      onClick={onSelect}
    >
      {candidate.leading}
      {candidate.stacked ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center sat-type-body">
            <span className="min-w-0 break-words">{title}</span>
            {badge}
          </span>
          {candidate.subtitle && (
            <span className="block min-w-0 break-all sat-type-compact text-[var(--sat-text-muted)]">
              {candidate.subtitle}
            </span>
          )}
        </span>
      ) : (
        <span className="min-w-0 break-words sat-type-body">
          {candidate.subtitle && (
            <span className="text-[var(--sat-text-muted)]">
              {candidate.subtitle}/
            </span>
          )}
          {title}
          {badge}
        </span>
      )}
      {candidate.trailing && (
        <span className="ml-auto shrink-0 sat-type-compact text-[var(--sat-text-muted)]">
          {candidate.trailing}
        </span>
      )}
    </Button>
  );
});
