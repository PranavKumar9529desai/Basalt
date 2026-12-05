/**
 * The card's own chrome (checkbox dot, title, continuation count, classic
 * chips) without editing or drag behaviour. Used by the board's DragOverlay
 * (`elevated`) and by read-only surfaces such as the search preview, so a
 * static card is never a second implementation of a card.
 */

import { Icon } from "@workspace/ui/components/icons";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { Card as CardModel } from "../types";
import { displayTitle } from "../lib/board";

export interface CardPreviewProps {
  card: CardModel;
  hideDates?: boolean;
  hideTags?: boolean;
  /** Lift + shadow for the drag overlay; flat when reused as a static card. */
  elevated?: boolean;
  /** Optional search query highlighted across title and continuation lines. */
  query?: string;
  /** Number of continuation lines to render inline (0 keeps only `+N`). */
  maxContinuationLines?: number;
}

function selectContinuationLines(
  lines: string[],
  query: string,
  maxLines: number,
): { visible: string[]; hiddenCount: number } {
  if (maxLines <= 0 || lines.length === 0) {
    return { visible: [], hiddenCount: lines.length };
  }
  const trimmed = lines.map((line) => line.trim()).filter(Boolean);
  if (trimmed.length === 0) {
    return { visible: [], hiddenCount: 0 };
  }
  const needle = query.trim().toLowerCase();
  const ordered = needle
    ? [
        ...trimmed.filter((line) => line.toLowerCase().includes(needle)),
        ...trimmed.filter((line) => !line.toLowerCase().includes(needle)),
      ]
    : trimmed;
  const visible = ordered.slice(0, maxLines);
  return { visible, hiddenCount: Math.max(0, trimmed.length - visible.length) };
}

export function CardPreview({
  card,
  hideDates,
  hideTags,
  elevated = true,
  query = "",
  maxContinuationLines = 0,
}: CardPreviewProps) {
  const done = card.check_char !== " ";
  const cardTitle = displayTitle(card);
  const showChips = !hideDates && (card.metadata.date || card.metadata.time);
  const showTags = !hideTags && card.metadata.tags.length > 0;
  const { visible: continuationLines, hiddenCount } = selectContinuationLines(
    card.lines,
    query,
    maxContinuationLines,
  );

  return (
    <div
      className={cn(
        "rounded-lg border border-[var(--sat-layout-border)] px-2.5 py-2",
        elevated ? "w-64 shadow-xl" : "w-full",
        done ? "bg-[var(--sat-surface-2)]" : "bg-[var(--sat-surface-1)]",
      )}
    >
      <div className="flex items-start gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border",
            done
              ? "border-transparent bg-[var(--sat-accent-fill)] text-[var(--sat-text-inverse)]"
              : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
          )}
        >
          {done && <Icon name="check" className="h-2.5 w-2.5" />}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 sat-type-body font-normal leading-snug text-[var(--sat-text-primary)]",
            done && "line-through text-[var(--sat-text-secondary)]",
          )}
        >
          {query ? <HighlightedText text={cardTitle} query={query} /> : cardTitle}
          {hiddenCount > 0 && (
            <span className="ml-1 sat-type-label text-[var(--sat-text-secondary)]">
              +{hiddenCount}
            </span>
          )}
        </span>
      </div>
      {continuationLines.length > 0 && (
        <div className="mt-1 space-y-0.5 pl-[22px]">
          {continuationLines.map((line, index) => (
            <p
              key={`${index}:${line}`}
              className="truncate sat-type-micro text-[var(--sat-text-secondary)]"
            >
              {query ? <HighlightedText text={line} query={query} /> : line}
            </p>
          ))}
        </div>
      )}
      {(showChips || showTags) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-[22px]">
          {!hideDates && card.metadata.date && (
            <span className="rounded bg-[var(--sat-surface-3)] px-1 py-px sat-type-label text-[var(--sat-text-secondary)]">
              {card.metadata.date}
            </span>
          )}
          {!hideDates && card.metadata.time && (
            <span className="rounded bg-[var(--sat-surface-3)] px-1 py-px sat-type-label text-[var(--sat-text-secondary)]">
              {card.metadata.time}
            </span>
          )}
          {!hideTags &&
            card.metadata.tags.map((tag) => (
              <span
                key={tag}
                className="rounded bg-[var(--sat-accent-fill)]/10 px-1 py-px sat-type-label text-[var(--sat-accent-primary)]"
              >
                #{tag}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}
