/**
 * The card's own chrome (checkbox dot, title, continuation count, classic
 * chips) without editing or drag behaviour. Used by the board's DragOverlay
 * (`elevated`) and by read-only surfaces such as the search preview, so a
 * static card is never a second implementation of a card.
 */

import { cn } from "@workspace/ui/lib/utils";
import type { Card as CardModel } from "../types";
import { displayTitle } from "../lib/board";

export interface CardPreviewProps {
  card: CardModel;
  hideDates?: boolean;
  hideTags?: boolean;
  /** Lift + shadow for the drag overlay; flat when reused as a static card. */
  elevated?: boolean;
}

export function CardPreview({
  card,
  hideDates,
  hideTags,
  elevated = true,
}: CardPreviewProps) {
  const done = card.check_char !== " ";
  const cardTitle = displayTitle(card);
  const showChips = !hideDates && (card.metadata.date || card.metadata.time);
  const showTags = !hideTags && card.metadata.tags.length > 0;

  return (
    <div
      className={cn(
        "w-64 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 py-2",
        elevated && "shadow-xl",
      )}
    >
      <div className="flex items-start gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 h-3.5 w-3.5 shrink-0 rounded-[4px] border",
            done
              ? "border-transparent bg-[var(--sat-accent-primary)]"
              : "border-[var(--sat-layout-border)]",
          )}
        />
        <span
          className={cn(
            "min-w-0 flex-1 text-[var(--sat-type-lg)] font-normal leading-snug text-[var(--sat-text-primary)]",
            done && "line-through text-[var(--sat-text-secondary)]",
          )}
        >
          {cardTitle}
          {card.lines.length > 0 && (
            <span className="ml-1 text-[var(--sat-type-sm)] text-[var(--sat-text-secondary)]">
              +{card.lines.length}
            </span>
          )}
        </span>
      </div>
      {(showChips || showTags) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-6">
          {!hideDates && card.metadata.date && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px text-[var(--sat-type-sm)] text-[var(--sat-text-secondary)]">
              {card.metadata.date}
            </span>
          )}
          {!hideDates && card.metadata.time && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px text-[var(--sat-type-sm)] text-[var(--sat-text-secondary)]">
              {card.metadata.time}
            </span>
          )}
          {!hideTags &&
            card.metadata.tags.map((tag) => (
              <span
                key={tag}
                className="rounded bg-[var(--sat-accent-primary)]/10 px-1 py-px text-[var(--sat-type-sm)] text-[var(--sat-accent-primary)]"
              >
                #{tag}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}
