import { IconFilePlus } from "@tabler/icons-react";
import { memo } from "react";

import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { segmentsOf, stemOf } from "@workspace/ui";
import { leafModeOrDefault } from "@workspace/utils";
import type { FileResult, QuickSwitcherOpenOptions } from "../types";
import { getDocumentBadge, LeafIcon } from "./LeafIcon";

export interface ResultRowProps {
  result: FileResult;
  isSelected: boolean;
  onSelect: (path: string, options?: QuickSwitcherOpenOptions) => void;
  optionId: string;
  query: string;
  leafKind?: string | null;
}

export const ResultRow = memo(function ResultRow({
  result,
  isSelected,
  onSelect,
  optionId,
  query,
  leafKind,
}: ResultRowProps) {
  const parts = segmentsOf(result.path);
  parts.pop();
  const dir = parts.join("/");
  const badge = getDocumentBadge(result.path);
  const displayName = stemOf(result.path);

  return (
    <Button
      id={optionId}
      // Virtualized rows cannot be native <option> elements.
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows cannot be native <option>; the listbox owns focus
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      tabIndex={-1}
      className={[
        "suggestion-item group my-0.5 h-[42px] w-full justify-start items-center gap-2.5 rounded-lg border px-3 transition-colors",
        isSelected
          ? "is-selected border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          : "border-transparent hover:bg-[var(--sat-surface-2)]",
      ].join(" ")}
      onClick={(e) => {
        onSelect(result.path, { mode: leafModeOrDefault(e.nativeEvent) });
      }}
    >
      <LeafIcon
        path={result.path}
        leafKind={leafKind}
        className={[
          "size-4 shrink-0 transition-colors",
          isSelected
            ? "text-[var(--sat-accent-primary)]"
            : "text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-primary)]",
        ].join(" ")}
      />
      <span className="suggestion-title min-w-0 flex-1 truncate text-left sat-type-body font-medium text-[var(--sat-text-primary)]">
        <HighlightedText
          text={displayName}
          query={query}
          indices={
            result.indices && result.indices.length > 0
              ? result.indices
              : undefined
          }
          markClassName={
            isSelected ? "text-[var(--sat-accent-primary)]" : undefined
          }
        />
      </span>
      <span className="flex min-w-0 max-w-[46%] shrink-0 items-center justify-end gap-1.5 pl-3">
        {badge && (
          <span className="shrink-0 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 sat-type-micro font-medium leading-none text-[var(--sat-text-muted)]">
            {badge}
          </span>
        )}
        <span className="min-w-0 truncate sat-type-label text-[var(--sat-text-faint)]">
          {dir || "Vault root"}
        </span>
      </span>
    </Button>
  );
});

/**
 * "Create new note: <query>" row (Obsidian quick-switcher parity). Rendered
 * as the last option whenever the query names no existing file, so Enter
 * creates the typed note instead of merely opening one.
 */
export const CreateNoteRow = memo(function CreateNoteRow({
  query,
  isSelected,
  onClick,
  optionId,
  disabled,
}: {
  query: string;
  isSelected: boolean;
  onClick: () => void;
  optionId: string;
  disabled?: boolean;
}) {
  return (
    <Button
      id={optionId}
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- row is a Button for styling; the listbox owns focus
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      tabIndex={-1}
      disabled={disabled}
      className={[
        "my-0.5 h-[42px] w-full justify-start gap-2.5 rounded-lg border px-3",
        isSelected
          ? "border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          : "border-transparent hover:bg-[var(--sat-surface-2)]",
      ].join(" ")}
      onClick={onClick}
    >
      <IconFilePlus
        size={16}
        stroke={1.5}
        className="shrink-0 text-[var(--sat-accent-primary)]"
      />
      <span className="min-w-0 flex-1 truncate text-left sat-type-body font-medium">
        Create new note:{" "}
        <HighlightedText
          text={query}
          query={query}
          markClassName="text-[var(--sat-accent-primary)]"
        />
      </span>
      {isSelected && (
        <span className="ml-auto shrink-0 select-none sat-type-micro text-[var(--sat-text-muted)]">
          <span className="flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 font-mono leading-none">
            ↵
          </span>
        </span>
      )}
    </Button>
  );
});
