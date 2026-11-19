import { memo } from "react";

import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { stemOf } from "@workspace/ui";
import { dirname, leafModeOrDefault } from "@workspace/utils";
import type { FileResult, QuickSwitcherOpenOptions } from "../types";
import { getDocumentBadge } from "./LeafIcon";

export interface ResultRowProps {
  result: FileResult;
  isSelected: boolean;
  onSelect: (path: string, options?: QuickSwitcherOpenOptions) => void;
  optionId: string;
  query: string;
}

export const ResultRow = memo(function ResultRow({
  result,
  isSelected,
  onSelect,
  optionId,
  query,
}: ResultRowProps) {
  const folder = result.folder ?? dirname(result.path);
  const badge = getDocumentBadge(result.path);
  const displayName = stemOf(result.path);
  // A path query scores the full path, so its indices are path-relative;
  // every other query scores the filename stem.
  const onPathBasis = result.indicesBasis === "path";
  const relativePath = folder ? `${folder}/${displayName}` : displayName;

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
        "suggestion-item flex min-h-[42px] w-full flex-col items-stretch justify-center rounded-lg border-0 px-3 py-2 text-left whitespace-normal transition-colors",
        isSelected
          ? "is-selected bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          : "hover:bg-[var(--sat-surface-2)]",
      ].join(" ")}
      onClick={(e) => {
        onSelect(result.path, { mode: leafModeOrDefault(e.nativeEvent) });
      }}
    >
      <span className="min-w-0 break-words sat-type-body">
        {onPathBasis ? (
          <HighlightedText
            text={relativePath}
            query={query}
            indices={result.indices}
          />
        ) : (
          <>
            {folder && (
              <span className="text-[var(--sat-text-muted)]">{folder}/</span>
            )}
            <span className="font-medium text-[var(--sat-text-primary)]">
              <HighlightedText
                text={displayName}
                query={query}
                indices={result.indices}
              />
            </span>
          </>
        )}
        {badge && (
          <span className="ml-1.5 inline-block shrink-0 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 align-baseline sat-type-micro font-medium leading-none text-[var(--sat-text-muted)]">
            {badge}
          </span>
        )}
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
        "my-0.5 h-[42px] w-full justify-start gap-2.5 rounded-lg border-0 px-3",
        isSelected
          ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          : "hover:bg-[var(--sat-surface-2)]",
      ].join(" ")}
      onClick={onClick}
    >
      <span className="min-w-0 flex-1 truncate text-left sat-type-body font-medium">
        Create new note:{" "}
        <HighlightedText
          text={query}
          query={query}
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
